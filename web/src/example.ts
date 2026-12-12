// The worked examples on the landing page. They make the same comparison the
// contract makes, on a 100 GNOT position with made-up prices and fees.
import { amounts, worth } from "../../lib/math";

export type Range = readonly [lower: number, upper: number];

export const SIZE = 100; // GNOT
export const SHARE = 0.2;
export const BOND = 5; // GNOT, 5% of the position
export const SWAP_COST = 0.007; // half the position swapped at the pool fee, the router fee and some slippage
export const FEES = 0.012; // earned over a period spent in range, as a share of the position

export const holds = (r: Range, tick: number) => tick >= r[0] && tick < r[1];

/** Value of `liquidity` in a range, in GNOT, without fees. */
export function valueOf(r: Range, liquidity: number, tick: number): number {
  const [a, b] = amounts(liquidity, r[0], r[1], tick);
  return worth(a, b, tick, true);
}

/** Liquidity that `value` GNOT buys in a range. */
export const liquidityFor = (r: Range, value: number, tick: number) => value / valueOf(r, 1, tick);

/** What the agent is paid, or what its bond pays the owner. */
export const payout = (gap: number) => Math.min(Math.abs(gap) * SHARE, gap < 0 ? BOND : Infinity);
