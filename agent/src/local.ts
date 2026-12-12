// Plays one full cycle on the local chain from scripts/local.sh: npm run local
//
// An owner deposits a position, the price leaves its range, the agent moves it,
// people trade for a while, and the contract pays whoever was right.

import { spawnSync } from "node:child_process";
import { GnoJSONRPCProvider, GnoWallet } from "@gnolang/gno-js-client";
import { TransactionEndpoint } from "@gnolang/tm2-js-client";
import { getVault, type Vault } from "../../lib/gena.js";

const RPC = "http://localhost:26657";
const NET = { rpc: RPC, realm: process.env.REALM || "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena" };
const WUGNOT = "gno.land/r/gnoland/wugnot.wugnot";
const GNS = "gno.land/r/gnoswap/gns.GNS";
const POOL = `${WUGNOT}:${GNS}:10000`;
const PERIOD = 600;

// Published test phrases that anyone can use. They only ever touch the local chain.
const PEOPLE = {
  trader: "source bonus chronic canvas draft south burst lottery vacant surface solve popular case indicate oppose farm nothing bullet exhibit title speed wink action roast",
  owner: "test test test test test test test test test test test junk",
  agent: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
};
type Person = keyof typeof PEOPLE;

const say = (text: string) => console.log(`\n[${new Date().toTimeString().slice(0, 8)}] ${text}`);
const wait = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));

function run(who: Person, file: string, args: string[], extra: Record<string, string> = {}): string {
  const env = { ...process.env, RPC, MNEMONIC: PEOPLE[who], MNEMONIC_FILE: "", ...extra };
  const r = spawnSync(process.execPath, ["--import", "tsx", `src/${file}.ts`, ...args], { env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${who} ${args.join(" ")}: ${r.stderr || r.stdout}`);
  return r.stdout;
}
const tool = (who: Person, ...args: (string | number)[]) => run(who, "tools", args.map(String));
const agent = () => {
  // Without a key the agent uses its fixed policy.
  const out = run("agent", "main", ["--once"], { MAX_BOND: "30000000", ...(process.env.AI_KEY ? {} : { AI: "off" }) });
  const mine = out.split("\n").filter((l) => l.includes(`#${id} `)).join("\n");
  if (mine) console.log(mine);
  return mine;
};
const myPositions = (): string[] => tool("owner", "positions").match(/\d+/g) ?? [];

let id = "";
const bank = await GnoWallet.fromMnemonic(PEOPLE.trader);
try {
  bank.connect(await GnoJSONRPCProvider.create(RPC));
  await bank.getAccountSequence();
} catch {
  console.error("No local chain at localhost:26657. Start it with scripts/local.sh first.");
  process.exit(1);
}

say("Setting up: accounts, a GNOT/GNS pool on GnoSwap, and a position for the owner");
for (const who of ["owner", "agent"] as const) {
  const to = tool(who, "address").trim();
  await bank.transferFunds(to, new Map([["ugnot", 100_000_000]]), TransactionEndpoint.BROADCAST_TX_COMMIT, {
    gas_wanted: 10_000_000n, gas_fee: "100000ugnot",
  });
  tool(who, "wrap", 30_000_000);
}
tool("trader", "send", GNS, tool("owner", "address").trim(), 100_000_000);
try {
  tool("trader", "price", POOL);
} catch {
  tool("trader", "create-pool", POOL, 13700);
  tool("trader", "wrap", 400_000_000);
  tool("trader", "mint", POOL, 6000, 20000, 60_000_000, 240_000_000);
  tool("trader", "history", POOL, 60);
}
const tick = () => Number(/tick: (-?\d+)/.exec(tool("trader", "price", POOL))![1]);
const lower = Math.round((tick() - 500) / 200) * 200;
const before = myPositions();
tool("owner", "mint", POOL, lower, lower + 1000, 4_000_000, 16_000_000);
id = myPositions().find((p) => !before.includes(p))!;

say(`The owner deposits position #${id}. Each move will be scored after ${PERIOD / 60} minutes`);
tool("owner", "deposit", id, PERIOD);
console.log(`Watch it at http://localhost:5173/#/positions/${id} if the web app is running`);

say("Someone sells a lot of GNOT and the price leaves the range");
tool("trader", "trade", POOL, 0, 16_000_000);
console.log(`range ${lower}..${lower + 1000}, price now at ${tick()}`);

say("Waiting a minute: the contract refuses moves until the new price has held");
await wait(75);

say("The agent looks at the position");
for (let i = 0; i < 6 && !/moved to/.test(agent()); i++) await wait(15);
if (!(await getVault(NET, id)).live) {
  console.log("The agent chose to hold, so there is nothing to score. Run this again for another position.");
  process.exit(0);
}

say("People trade while the move is being scored");
for (let i = 0; i < 5; i++) {
  await wait(95);
  tool("trader", "trade", POOL, 0, 400_000);
  tool("trader", "trade", POOL, 1, 1_600_000);
}

say("Waiting for the period to end, then settling");
let vault: Vault;
do {
  await wait(15);
  agent();
  vault = await getVault(NET, id);
} while (vault.history.length === 0);

const m = vault.history[0];
const gnot = (n: number) => (n / 1e6).toFixed(6) + " GNOT";
say("Result");
console.log(`with the agent  ${gnot(m.managed)}\nleft alone      ${gnot(m.alone)}`);
console.log(
  m.outcome === "won" ? `The agent beat doing nothing and was paid ${gnot(m.agentPaid)}`
  : m.outcome === "lost" ? `The agent did worse, so its bond paid the owner ${gnot(m.ownerPaid)}`
  : `Outcome: ${m.outcome}, nobody was paid`,
);
process.exit(0);
