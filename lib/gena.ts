// Typed reads of the Gena realm. Field order follows the structs in realm/gena.

import { evaluate, type Network, type Value } from "./chain.js";

export interface Rules {
  rev: number;
  agent: string;
  quoteIs0: boolean;
  maxOffset: number;
  minWidth: number;
  maxWidth: number;
  slipBps: number;
  periodSec: number;
  shareBps: number;
  bondBps: number;
}

export type Outcome = "" | "won" | "lost" | "even" | "waived";

export interface Move {
  agent: string;
  reason: string;
  at: number;
  endsAt: number;
  oldLower: number;
  oldUpper: number;
  newLower: number;
  newUpper: number;
  oldLiq: bigint;
  newLiq: bigint;
  sell0: boolean;
  swapIn: number;
  swapOut: number;
  back0: number;
  back1: number;
  bond: number;
  shareBps: number;
  outcome: Outcome;
  settledAt: number;
  priceTick: number;
  managed: number;
  alone: number;
  agentPaid: number;
  ownerPaid: number;
}

export interface Vault {
  id: string;
  owner: string;
  poolKey: string;
  token0: string;
  token1: string;
  fee: number;
  lower: number;
  upper: number;
  rules: Rules;
  paused: boolean;
  moveCount: number;
  tick: number;
  liquidity: bigint;
  value: number; // in the quote token, without fees
  bondNeeded: number;
  live: Move | null;
  history: Move[]; // oldest first
}

export interface AgentRecord {
  agent: string;
  name: string;
  moves: number;
  won: number;
  lost: number;
  even: number;
  waived: number;
  netPpm: number;
}

const POOL = "gno.land/r/gnoswap/pool";

const num = (v: Value) => Number(v);
const str = (v: Value) => String(v ?? "");

function rules(v: Value): Rules {
  const f = v as Value[];
  return {
    rev: num(f[0]), agent: str(f[1]), quoteIs0: Boolean(f[2]),
    maxOffset: num(f[3]), minWidth: num(f[4]), maxWidth: num(f[5]),
    slipBps: num(f[6]), periodSec: num(f[7]), shareBps: num(f[8]), bondBps: num(f[9]),
  };
}

function move(v: Value): Move {
  const f = v as Value[];
  return {
    agent: str(f[0]), reason: str(f[1]), at: num(f[2]), endsAt: num(f[3]),
    oldLower: num(f[4]), oldUpper: num(f[5]), newLower: num(f[6]), newUpper: num(f[7]),
    oldLiq: BigInt(str(f[8]) || 0), newLiq: BigInt(str(f[9]) || 0), sell0: Boolean(f[10]),
    swapIn: num(f[11]), swapOut: num(f[12]), back0: num(f[13]), back1: num(f[14]),
    bond: num(f[15]), shareBps: num(f[16]), outcome: str(f[17]) as Outcome,
    settledAt: num(f[18]), priceTick: num(f[19]), managed: num(f[20]), alone: num(f[21]),
    agentPaid: num(f[22]), ownerPaid: num(f[23]),
  };
}

function record(v: Value): AgentRecord {
  const f = v as Value[];
  return {
    agent: str(f[0]), name: str(f[1]), moves: num(f[2]), won: num(f[3]),
    lost: num(f[4]), even: num(f[5]), waived: num(f[6]), netPpm: num(f[7]),
  };
}

export async function getVault(net: Network, id: string): Promise<Vault> {
  const [view] = await evaluate(net.rpc, net.realm, `View(${BigInt(id)})`);
  const [vault, tick, liquidity, value, bondNeeded, scoring, live, history] = view as Value[];
  const f = vault as Value[];
  return {
    id: str(f[0]), owner: str(f[1]), poolKey: str(f[2]), token0: str(f[3]), token1: str(f[4]),
    fee: num(f[5]), lower: num(f[6]), upper: num(f[7]), rules: rules(f[8]),
    paused: Boolean(f[9]), moveCount: num(f[10]),
    tick: num(tick), liquidity: BigInt(str(liquidity)), value: num(value), bondNeeded: num(bondNeeded),
    live: scoring ? move(live) : null,
    history: ((history as Value[]) ?? []).map(move),
  };
}

export async function getVaults(net: Network, limit = 50): Promise<Vault[]> {
  const [ids] = await evaluate(net.rpc, net.realm, `VaultIDs(0,${limit})`);
  return Promise.all(((ids as Value[]) ?? []).map((id) => getVault(net, str(id))));
}

export async function getAgents(net: Network, limit = 50): Promise<AgentRecord[]> {
  const [list] = await evaluate(net.rpc, net.realm, `Agents(0,${limit})`);
  return ((list as Value[]) ?? []).map(record);
}

export async function getBond(net: Network, agent: string, token: string): Promise<{ free: number; locked: number }> {
  const [free, locked] = await evaluate(net.rpc, net.realm, `GetBond("${agent}","${token}")`);
  return { free: num(free), locked: num(locked) };
}

/** Average tick over the last `seconds`, from the pool's price history. Null if it does not go back that far. */
export async function averageTick(net: Network, poolKey: string, seconds: number): Promise<number | null> {
  try {
    const [tick] = await evaluate(net.rpc, POOL, `OracleConsult("${poolKey}",${seconds})`);
    return num(tick);
  } catch {
    return null;
  }
}

/** A stretch of time during which the pool's price did not change. */
export interface Stay {
  from: number; // unix seconds
  tick: number;
}

/**
 * The price after each block that had trades, oldest first, as far back as the
 * pool remembers. GnoSwap records the time and the running sum of ticks, so
 * the tick between two records is the difference of the sums over the time.
 */
export async function pricePath(net: Network, poolKey: string, tick: number): Promise<Stay[]> {
  const [flat] = await evaluate(net.rpc, POOL,
    `func() []int64 { out := []int64{}; n := GetSlot0("${poolKey}").observationCardinality; ` +
    `for i := uint16(0); i < n; i++ { o, err := GetObservationAt("${poolKey}", i); ` +
    `if err == nil && o.Initialized() { out = append(out, o.BlockTimestamp(), o.TickCumulative()) } }; return out }()`);
  return readPath(((flat as Value[]) ?? []).map(num), tick);
}

/** Turns time and tick-sum pairs, in any order, into the price path. */
export function readPath(flat: number[], tick: number): Stay[] {
  const records: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) records.push([flat[i], flat[i + 1]]);
  records.sort((a, b) => a[0] - b[0]);
  return records.map(([from, sum], i) => {
    const next = records[i + 1];
    return { from, tick: next ? Math.round((next[1] - sum) / (next[0] - from)) : tick };
  });
}

export async function poolState(net: Network, poolKey: string) {
  const [[tick], [liquidity], [spacing]] = await Promise.all([
    evaluate(net.rpc, POOL, `GetSlot0Tick("${poolKey}")`),
    evaluate(net.rpc, POOL, `GetLiquidity("${poolKey}")`),
    evaluate(net.rpc, POOL, `GetTickSpacing("${poolKey}")`),
  ]);
  return { tick: num(tick), liquidity: BigInt(str(liquidity)), spacing: num(spacing) };
}
