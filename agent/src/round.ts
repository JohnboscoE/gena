// One round of the agent: settle finished moves, and make new ones where it
// expects to beat doing nothing.

import { averageTick, getBond, getVaults, poolState, pricePath, type Vault } from "../../lib/gena.js";
import { chainTime, evaluate } from "../../lib/chain.js";
import { decide } from "./decide.js";
import { inRange, options, type Market } from "./options.js";
import { Wallet } from "./wallet.js";
import { tokenPackage, type AgentNet } from "./config.js";

const MAX_BOND = Number(process.env.MAX_BOND ?? 0); // base units the agent may add to its bond by itself
const WUGNOT = "gno.land/r/gnoland/wugnot.wugnot";
const MAX_DEVIATION = 100; // ticks, the realm refuses moves beyond this
const LOOKBACK = [60, 300, 1800, 3600, 21600, 86400];

const log = (net: AgentNet, id: string, ...text: unknown[]) =>
  console.log(new Date().toISOString().slice(11, 19), `${net.label ? net.label + " " : ""}#${id}`, ...text);

// What each vault looked like when the agent last chose to hold. It is asked
// again once something has changed, or after a while, as trading may have picked up.
const held = new Map<string, { tick: number; inRange: boolean; rev: number; moves: number; at: number }>();

async function market(net: AgentNet, v: Vault, now: number): Promise<Market> {
  const [pool, ...past] = await Promise.all([
    poolState(net, v.poolKey),
    ...LOOKBACK.map(async (seconds) => ({ seconds, tick: await averageTick(net, v.poolKey, seconds) })),
  ]);
  const known = past.filter((p): p is { seconds: number; tick: number } => p.tick !== null);
  if (known[0]?.seconds !== LOOKBACK[0]) throw new Error("the pool has no price history yet");
  const path = await pricePath(net, v.poolKey, pool.tick);
  return { tick: pool.tick, average: known[0].tick, liquidity: Number(pool.liquidity), spacing: pool.spacing, past: known, path, now };
}

function unchanged(net: AgentNet, v: Vault, now: number): boolean {
  const last = held.get(net.rpc + v.id);
  return (
    last !== undefined && now - last.at < Math.min(v.rules.periodSec, 3600) && last.rev === v.rules.rev && last.moves === v.moveCount &&
    last.inRange === inRange(v) && Math.abs(last.tick - v.tick) < (v.upper - v.lower) / 10
  );
}

/** Makes sure enough bond is posted, topping up from the wallet within MAX_BOND. */
async function ensureBond(net: AgentNet, w: Wallet, v: Vault): Promise<boolean> {
  const token = v.rules.quoteIs0 ? v.token0 : v.token1;
  const need = Math.ceil(v.bondNeeded * 1.02); // the price may move a little first
  const { free, locked } = await getBond(net, w.address, token);
  if (free >= need) return true;
  const add = need - free;
  if (free + locked + add > MAX_BOND) {
    log(net, v.id, `needs a bond of ${need} but only ${free} is free, and MAX_BOND is ${MAX_BOND}`);
    return false;
  }
  // Wrapped GNOT can be made from the agent's own GNOT, in the same transaction.
  const have = Number((await evaluate(net.rpc, "gno.land/r/nt/grc20reg/v0", `MustGet("${token}").BalanceOf("${w.address}")`))[0]);
  const wrap = token === WUGNOT && have < add ? add - have : 0;
  const { hash } = await w.send(
    ...(wrap ? [{ pkg: tokenPackage(WUGNOT), func: "Deposit", args: [], send: wrap }] : []),
    { pkg: tokenPackage(token), func: "Approve", args: [net.realmAddress, add] },
    { pkg: net.realm, func: "PostBond", args: [token, add] },
  );
  log(net, v.id, `added ${add} to the bond`, hash);
  return true;
}

async function tend(net: AgentNet, w: Wallet, v: Vault, now: number): Promise<void> {
  if (v.live) {
    if (now < v.live.endsAt) return;
    const { hash } = await w.send({ pkg: net.realm, func: "Settle", args: [v.id] });
    log(net, v.id, "settled", hash);
    return;
  }
  if (v.paused || (v.rules.agent && v.rules.agent !== w.address) || unchanged(net, v, now)) return;

  const m = await market(net, v, now);
  if (Math.abs(m.tick - m.average) > MAX_DEVIATION) {
    log(net, v.id, `waiting: price is ${Math.abs(m.tick - m.average)} ticks from its one-minute average`);
    return;
  }
  const choice = await decide(v, m, options(v, m));
  const o = choice.option;
  if (!o) {
    log(net, v.id, `holding (${choice.by}): ${choice.reason}`);
    held.set(net.rpc + v.id, { tick: v.tick, inRange: inRange(v), rev: v.rules.rev, moves: v.moveCount, at: now });
    return;
  }
  if (!(await ensureBond(net, w, v))) return;
  const { hash, gas } = await w.send({
    pkg: net.realm,
    func: "Rebalance",
    args: [v.id, v.rules.rev, o.lower, o.upper, o.sell0, o.amountIn, 0, choice.reason],
  });
  log(net, v.id, `moved to ${o.lower}..${o.upper} (${choice.by}, gas ${gas}): ${choice.reason}`, hash);
}

/**
 * Looks at every vault once. Finished moves are settled first. With a deadline
 * (in milliseconds) no vault is started after it, and the order of the rest
 * changes each time so that none is always left out. Returns false if any vault
 * could not be dealt with, so the caller can try again.
 */
export async function round(net: AgentNet, w: Wallet, deadline = Infinity): Promise<boolean> {
  let ok = true;
  const [vaults, now] = await Promise.all([getVaults(net), chainTime(net.rpc)]);
  const order = vaults.map((v) => ({ v, at: v.live ? -1 : Math.random() })).sort((a, b) => a.at - b.at);
  for (const { v } of order) {
    if (Date.now() > deadline) {
      console.log("out of time, the other positions wait for the next round");
      return ok;
    }
    try {
      await tend(net, w, v, now);
    } catch (e) {
      log(net, v.id, "skipped:", (e as Error).message);
      ok = false;
    }
  }
  return ok;
}
