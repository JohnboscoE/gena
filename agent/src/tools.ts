// Commands for trying Gena out: npm run tool -- <command> [args]
//
// Amounts are in base units (1 GNOT = 1000000). <pool> is "token0:token1:fee".

import { evaluate } from "../../lib/chain.js";
import { getVault, poolState } from "../../lib/gena.js";
import { sqrtAt } from "../../lib/math.js";
import { NET, POOL_ADDRESS, ROUTER_ADDRESS, tokenPackage } from "./config.js";
import { Wallet, type Call } from "./wallet.js";

const FAR = 9999999999; // deadline
const WUGNOT = "gno.land/r/gnoland/wugnot";
const SWAP = "gno.land/r/gnoswap";

const approve = (token: string, spender: string, amount: number | string): Call => ({
  pkg: tokenPackage(token), func: "Approve", args: [spender, amount],
});
const split = (pool: string) => {
  const [token0, token1, fee] = pool.split(":");
  return { token0, token1, fee };
};

const commands: Record<string, { usage: string; run: (w: Wallet, ...args: string[]) => Promise<unknown> }> = {
  address: { usage: "", run: async (w) => w.address },

  wrap: {
    usage: "<ugnot>",
    run: (w, amount) => w.send({ pkg: WUGNOT, func: "Deposit", args: [], send: Number(amount) }),
  },

  balance: {
    usage: "<token> [address]",
    run: async (w, token, who = w.address) =>
      (await evaluate(NET.rpc, "gno.land/r/nt/grc20reg/v0", `MustGet("${token}").BalanceOf("${who}")`))[0],
  },

  trade: {
    usage: "<pool> <0|1, the token to sell> <amount>",
    run: (w, pool, side, amount) => {
      const { token0, token1, fee } = split(pool);
      const [from, to] = side === "0" ? [token0, token1] : [token1, token0];
      return w.send(
        approve(from, ROUTER_ADDRESS, amount),
        { pkg: `${SWAP}/router`, func: "ExactInSingleSwapRoute", args: [from, to, amount, `${from}:${to}:${fee}`, 0, 0, FAR, ""] },
      );
    },
  },

  "create-pool": {
    usage: "<pool> <starting tick>, local chain only, as the GnoSwap admin",
    run: (w, pool, tick) => {
      const { token0, token1, fee } = split(pool);
      const price = BigInt(Math.floor(sqrtAt(Number(tick)) * 2 ** 48)) << 48n;
      return w.send(
        { pkg: `${SWAP}/pool`, func: "SetPoolCreationFee", args: [0] },
        { pkg: `${SWAP}/pool`, func: "CreatePool", args: [token0, token1, fee, price] },
      );
    },
  },

  send: {
    usage: "<token> <address> <amount>",
    run: (w, token, to, amount) => w.send({ pkg: tokenPackage(token), func: "Transfer", args: [to, amount] }),
  },

  price: {
    usage: "<pool>",
    run: (_, pool) => poolState(NET, pool),
  },

  mint: {
    usage: "<pool> <lower tick> <upper tick> <amount0> <amount1>",
    run: (w, pool, lower, upper, x0, x1) => {
      const { token0, token1, fee } = split(pool);
      return w.send(
        approve(token0, POOL_ADDRESS, x0),
        approve(token1, POOL_ADDRESS, x1),
        { pkg: `${SWAP}/position`, func: "Mint", args: [token0, token1, fee, lower, upper, x0, x1, 0, 0, FAR, w.address, ""] },
      );
    },
  },

  positions: {
    usage: "",
    run: async (w) => {
      const [count] = await evaluate(NET.rpc, `${SWAP}/gnft`, "TotalSupply()");
      const mine: string[] = [];
      for (let i = 1; i <= Number(count) + 50; i++) {
        try {
          const [owner] = await evaluate(NET.rpc, `${SWAP}/gnft`, `MustOwnerOf("${i}")`);
          if (owner === w.address) mine.push(String(i));
        } catch {} // burned or not minted yet
      }
      return mine;
    },
  },

  history: {
    usage: "<pool> <observations>",
    run: (w, pool, size) => {
      const { token0, token1, fee } = split(pool);
      return w.send({ pkg: `${SWAP}/pool`, func: "IncreaseObservationCardinalityNext", args: [token0, token1, fee, size] });
    },
  },

  deposit: {
    usage: "<position id> [period seconds] [agent address]",
    run: (w, id, period = "600", agent = "") =>
      w.send(
        { pkg: `${SWAP}/gnft`, func: "Approve", args: [NET.realmAddress, id] },
        // value in token0, offset 1000, width 400 to 20000, slippage 1%, share 20%, bond 5%
        { pkg: NET.realm, func: "Deposit", args: [id, agent, true, 1000, 400, 20000, 100, period, 2000, 500] },
      ),
  },

  bond: {
    usage: "<token> <amount>",
    run: (w, token, amount) =>
      w.send(approve(token, NET.realmAddress, amount), { pkg: NET.realm, func: "PostBond", args: [token, amount] }),
  },

  name: { usage: "<name>", run: (w, name) => w.send({ pkg: NET.realm, func: "SetName", args: [name] }) },
  settle: { usage: "<position id>", run: (w, id) => w.send({ pkg: NET.realm, func: "Settle", args: [id] }) },
  withdraw: { usage: "<position id>", run: (w, id) => w.send({ pkg: NET.realm, func: "Withdraw", args: [id] }) },
  show: { usage: "<position id>", run: (_, id) => getVault(NET, id) },
};

const [name, ...args] = process.argv.slice(2);
const command = commands[name];
if (!command) {
  console.log("commands:");
  for (const [n, c] of Object.entries(commands)) console.log(`  ${n} ${c.usage}`);
  process.exit(name ? 1 : 0);
}
const wallet = await Wallet.open(NET.rpc);
try {
  console.log(await command.run(wallet, ...args));
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
