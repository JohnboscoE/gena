// Works out which moves a vault's rules allow and what each would do.
// The AI picks among these, so it can never ask for something out of bounds.

import type { Vault } from "../../lib/gena.js";
import { amounts, liquidityAfter, sizeSwap, worth } from "../../lib/math.js";

export interface Market {
  tick: number;
  average: number; // last minute, what the realm measures offsets from
  liquidity: number; // active in the pool, this position included
  spacing: number;
  past: { seconds: number; tick: number }[]; // average tick over the last N seconds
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

/** Largest distance between the current price and its past averages, in ticks. */
export function travelled(m: Market): number {
  return Math.max(0, ...m.past.map((p) => Math.abs(p.tick - m.tick)));
}

const round = (n: number, digits: number) => Number(n.toFixed(digits));
