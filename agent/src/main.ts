// The agent. It watches every vault, settles finished moves, and makes new
// ones when it expects to beat doing nothing.

import { averageTick, getBond, getVaults, poolState, pricePath, type Vault } from "../../lib/gena.js";
import { chainTime } from "../../lib/chain.js";
import { decide } from "./decide.js";
import { inRange, options, type Market } from "./options.js";
import { Wallet } from "./wallet.js";
import { NET, tokenPackage } from "./config.js";

const EVERY = Number(process.env.EVERY_SECONDS ?? 30) * 1000;
const MAX_BOND = Number(process.env.MAX_BOND ?? 0); // base units the agent may add to its bond by itself
const MAX_DEVIATION = 100; // ticks, the realm refuses moves beyond this
const LOOKBACK = [60, 300, 1800, 3600, 21600, 86400];

const log = (id: string, ...text: unknown[]) => console.log(new Date().toISOString().slice(11, 19), `#${id}`, ...text);

// What each vault looked like when the agent last chose to hold. It is asked
// again once something has changed, or after a while, as trading may have picked up.
const held = new Map<string, { tick: number; inRange: boolean; rev: number; moves: number; at: number }>();

async function market(v: Vault, now: number): Promise<Market> {
  const [pool, ...past] = await Promise.all([
    poolState(NET, v.poolKey),
    ...LOOKBACK.map(async (seconds) => ({ seconds, tick: await averageTick(NET, v.poolKey, seconds) })),
  ]);
  const known = past.filter((p): p is { seconds: number; tick: number } => p.tick !== null);
  if (known[0]?.seconds !== LOOKBACK[0]) throw new Error("the pool has no price history yet");
  const path = await pricePath(NET, v.poolKey, pool.tick);
  return { tick: pool.tick, average: known[0].tick, liquidity: Number(pool.liquidity), spacing: pool.spacing, past: known, path, now };
}

function unchanged(v: Vault, now: number): boolean {
  const last = held.get(v.id);
  return (
    last !== undefined && now - last.at < Math.min(v.rules.periodSec, 3600) && last.rev === v.rules.rev && last.moves === v.moveCount &&
    last.inRange === inRange(v) && Math.abs(last.tick - v.tick) < (v.upper - v.lower) / 10
  );
}

/** Makes sure enough bond is posted, topping up from the wallet within MAX_BOND. */
async function ensureBond(w: Wallet, v: Vault): Promise<boolean> {
  const token = v.rules.quoteIs0 ? v.token0 : v.token1;
  const need = Math.ceil(v.bondNeeded * 1.02); // the price may move a little first
  const { free, locked } = await getBond(NET, w.address, token);
  if (free >= need) return true;
  const add = need - free;
  if (free + locked + add > MAX_BOND) {
    log(v.id, `needs a bond of ${need} but only ${free} is free, and MAX_BOND is ${MAX_BOND}`);
    return false;
  }
  const { hash } = await w.send(
    { pkg: tokenPackage(token), func: "Approve", args: [NET.realmAddress, add] },
    { pkg: NET.realm, func: "PostBond", args: [token, add] },
  );
  log(v.id, `added ${add} to the bond`, hash);
  return true;
}

async function tend(w: Wallet, v: Vault, now: number): Promise<void> {
  if (v.live) {
    if (now < v.live.endsAt) return;
    const { hash } = await w.send({ pkg: NET.realm, func: "Settle", args: [v.id] });
    log(v.id, "settled", hash);
    return;
  }
  if (v.paused || (v.rules.agent && v.rules.agent !== w.address) || unchanged(v, now)) return;

  const m = await market(v, now);
  if (Math.abs(m.tick - m.average) > MAX_DEVIATION) {
    log(v.id, `waiting: price is ${Math.abs(m.tick - m.average)} ticks from its one-minute average`);
    return;
  }
  const choice = await decide(v, m, options(v, m));
  const o = choice.option;
  if (!o) {
    log(v.id, `holding (${choice.by}): ${choice.reason}`);
    held.set(v.id, { tick: v.tick, inRange: inRange(v), rev: v.rules.rev, moves: v.moveCount, at: now });
    return;
  }
  if (!(await ensureBond(w, v))) return;
  const { hash, gas } = await w.send({
    pkg: NET.realm,
    func: "Rebalance",
    args: [v.id, v.rules.rev, o.lower, o.upper, o.sell0, o.amountIn, 0, choice.reason],
  });
  log(v.id, `moved to ${o.lower}..${o.upper} (${choice.by}, gas ${gas}): ${choice.reason}`, hash);
}

async function tick(w: Wallet): Promise<void> {
  const [vaults, now] = await Promise.all([getVaults(NET), chainTime(NET.rpc)]);
  for (const v of vaults) {
    try {
      await tend(w, v, now);
    } catch (e) {
      log(v.id, "skipped:", (e as Error).message);
    }
  }
}

const wallet = await Wallet.open(NET.rpc);
console.log(`agent ${wallet.address}\nrealm ${NET.realm}`);
for (;;) {
  try {
    await tick(wallet);
  } catch (e) {
    console.log("could not read the chain:", (e as Error).message);
  }
  if (process.argv.includes("--once")) break;
  await new Promise((r) => setTimeout(r, EVERY));
}
