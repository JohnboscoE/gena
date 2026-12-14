// Works out which moves a vault's rules allow and what each would do.
// The AI picks among these, so it can never ask for something out of bounds.

import type { Stay, Vault } from "../../lib/gena.js";
import { amounts, liquidityAfter, sizeSwap, sqrtAt, worth } from "../../lib/math.js";

export interface Market {
  tick: number;
  average: number; // last minute, what the realm measures offsets from
  liquidity: number; // active in the pool, this position included
  spacing: number;
  past: { seconds: number; tick: number }[]; // average tick over the last N seconds
  path?: Stay[]; // price after each block with trades
  now?: number; // chain time
}

/** Fees a range would collect over one scoring period, in basis points of the position. */
export interface Fees {
  atLastPeriodsPace: number;
  atLastHoursPace: number;
  atLastDaysPace: number;
}

export interface Option {
  lower: number;
  upper: number;
  width: number;
  sell0: boolean;
  amountIn: number;
  /** Fees earned per unit of trading while in range, against the current range at its best. */
  feePower: number;
  /** What the swap loses right away, in basis points of the position. */
  costBps: number;
  /** What its fees would come to if trading carries on as it has. Missing when the pool has no record. */
  feesBps?: Fees;
  /** How much of the position goes into the range. The rest goes back to the owner and earns nothing. */
  investedPercent: number;
  /** How far the price can travel from here before leaving the range. */
  roomDown: number;
  roomUp: number;
}

const ROUTER_FEE = 0.0015;
const WIDTHS = [2, 4, 8, 16, 32]; // half-widths, in tick spacings

export const inRange = (v: Vault) => v.tick >= v.lower && v.tick < v.upper;

export function options(v: Vault, m: Market): Option[] {
  const r = v.rules;
  const own = Number(v.liquidity);
  const others = Math.max(m.liquidity - (inRange(v) ? own : 0), 0);
  const [x0, x1] = amounts(own, v.lower, v.upper, m.tick);
  const total = worth(x0, x1, m.tick, r.quoteIs0);
  const fee = v.fee / 1e6;
  const middle = Math.round(m.average / m.spacing) * m.spacing;

  const build = (lower: number, upper: number): Option => {
    // Stay well inside the owner's slippage rule, which the realm enforces.
    const swap = sizeSwap(x0, x1, lower, upper, m.tick, others, fee, (r.slipBps / 10000) * 0.6);
    const liquidity = liquidityAfter(x0, x1, swap, lower, upper);
    const lost = swap.sell0
      ? worth(swap.amountIn, 0, m.tick, r.quoteIs0) - worth(0, swap.out * (1 - ROUTER_FEE), m.tick, r.quoteIs0)
      : worth(0, swap.amountIn, m.tick, r.quoteIs0) - worth(swap.out * (1 - ROUTER_FEE), 0, m.tick, r.quoteIs0);
    const used = worth(...amounts(liquidity, lower, upper, swap.endTick), m.tick, r.quoteIs0);
    return {
      lower, upper, width: upper - lower,
      sell0: swap.sell0,
      amountIn: swap.amountIn,
      feePower: round(liquidity / own, 2),
      costBps: round((lost / total) * 10000, 1),
      feesBps: expectedFees(v, m, liquidity),
      investedPercent: Math.min(100, Math.round((used / (total - lost)) * 100)),
      roomDown: m.tick - lower,
      roomUp: upper - m.tick,
    };
  };

  const found: Option[] = [];
  for (const n of WIDTHS) {
    const width = 2 * n * m.spacing;
    if (width < r.minWidth || width > r.maxWidth) continue;
    const allowed: Option[] = [];
    for (let shift = 1 - n; shift < n; shift++) {
      const centre = middle + shift * m.spacing;
      const [lower, upper] = [centre - width / 2, centre + width / 2];
      if (Math.abs(centre - m.average) > r.maxOffset || (lower === v.lower && upper === v.upper)) continue;
      if (m.tick - lower < m.spacing / 2 || upper - m.tick < m.spacing / 2) continue;
      allowed.push(build(lower, upper));
    }
    // Centred on the price, and also the one that puts the most to work. In a
    // thin pool a full swap costs too much, so a range that suits the tokens
    // already held can be far better than a centred one.
    const centred = allowed.find((o) => o.lower + o.upper === 2 * middle);
    const fullest = allowed.reduce<Option | undefined>((best, o) => (!best || o.feePower > best.feePower ? o : best), undefined);
    if (centred) found.push(centred);
    if (fullest && fullest !== centred && fullest.feePower > 1.2 * (centred?.feePower ?? 0)) found.push(fullest);
  }
  return found;
}

/**
 * Fees earned over one scoring period by `liquidity` in a range around the
 * price, if trading keeps the pace of the last `seconds`.
 *
 * Moving the price takes a set amount of tokens per unit of liquidity, so the
 * distance it travelled gives the trading, and so the fees. Trades that cancel
 * out within one block are not seen, which makes this a low estimate.
 */
export function feesAtPace(v: Vault, m: Market, liquidity: number, seconds: number): number | undefined {
  if (!m.path?.length || !m.now) return undefined;
  const since = Math.max(m.now - seconds, m.path[0].from);
  const covered = Math.max(m.now - since, 60);
  let [sold0, sold1] = [0, 0]; // per unit of liquidity
  for (let i = 1; i < m.path.length; i++) {
    if (m.path[i].from <= since) continue;
    const [a, b] = [sqrtAt(m.path[i - 1].tick), sqrtAt(m.path[i].tick)];
    if (b < a) sold0 += 1 / b - 1 / a;
    else sold1 += b - a;
  }
  const own = inRange(v) ? Number(v.liquidity) : 0;
  const shared = m.liquidity / (m.liquidity - own + liquidity); // the same trades, split with the new liquidity
  const fee = v.fee / 1e6;
  const perUnit = (fee / (1 - fee)) * shared * (v.rules.periodSec / covered);
  return worth(sold0 * liquidity * perUnit, sold1 * liquidity * perUnit, m.tick, v.rules.quoteIs0);
}

/** The same in basis points of the position, at three paces. */
export function expectedFees(v: Vault, m: Market, liquidity: number): Fees | undefined {
  const total = worth(...amounts(Number(v.liquidity), v.lower, v.upper, m.tick), m.tick, v.rules.quoteIs0);
  const bps = (seconds: number) => {
    const fees = feesAtPace(v, m, liquidity, seconds);
    return fees === undefined ? undefined : round((fees / total) * 10000, 1);
  };
  const [atLastPeriodsPace, atLastHoursPace, atLastDaysPace] = [bps(v.rules.periodSec), bps(3600), bps(86400)];
  if (atLastPeriodsPace === undefined || atLastHoursPace === undefined || atLastDaysPace === undefined) return undefined;
  return { atLastPeriodsPace, atLastHoursPace, atLastDaysPace };
}

/** Largest distance between the current price and its past averages, in ticks. */
export function travelled(m: Market): number {
  return Math.max(0, ...m.past.map((p) => Math.abs(p.tick - m.tick)));
}

const round = (n: number, digits: number) => Number(n.toFixed(digits));
