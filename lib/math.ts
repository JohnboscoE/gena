// Concentrated-liquidity math in floating point. Good enough for choosing and
// displaying. The realm does its own exact math and has the last word.

export const sqrtAt = (tick: number) => 1.0001 ** (tick / 2);
export const priceAt = (tick: number) => 1.0001 ** tick;

/** Token amounts held by `liquidity` in a range when the price is at `tick`. */
export function amounts(liquidity: number, lower: number, upper: number, tick: number): [number, number] {
  return amountsAt(liquidity, sqrtAt(lower), sqrtAt(upper), sqrtAt(tick));
}

function amountsAt(liquidity: number, a: number, b: number, s: number): [number, number] {
  const p = Math.min(Math.max(s, a), b);
  return [liquidity * (1 / p - 1 / b), liquidity * (p - a)];
}

/** Liquidity the amounts can fund in a range, limited by the scarcer token. */
function fundable(x0: number, x1: number, a: number, b: number, s: number): number {
  const [n0, n1] = amountsAt(1, a, b, s);
  return Math.min(n0 > 0 ? x0 / n0 : Infinity, n1 > 0 ? x1 / n1 : Infinity);
}

/** Value of two amounts in the quote token. */
export function worth(x0: number, x1: number, tick: number, quoteIs0: boolean): number {
  return quoteIs0 ? x0 + x1 / priceAt(tick) : x1 + x0 * priceAt(tick);
}

export interface Swap {
  sell0: boolean;
  amountIn: number;
  out: number;
  endTick: number;
}

/** Result of a swap against constant liquidity. `fee` is a fraction, taken from the input. */
export function swapOut(sell0: boolean, amountIn: number, tick: number, liquidity: number, fee: number): Swap {
  const s = sqrtAt(tick);
  const x = amountIn * (1 - fee);
  if (liquidity <= 0) return { sell0, amountIn, out: 0, endTick: tick };
  const end = sell0 ? 1 / (1 / s + x / liquidity) : s + x / liquidity;
  const out = sell0 ? liquidity * (s - end) : liquidity * (1 / s - 1 / end);
  return { sell0, amountIn, out, endTick: (2 * Math.log(end)) / Math.log(1.0001) };
}

/**
 * Finds the swap that lets the amounts fund the most liquidity in a range,
 * without losing more than `maxLoss` to price impact.
 */
export function sizeSwap(
  x0: number, x1: number, lower: number, upper: number,
  tick: number, poolLiquidity: number, fee: number, maxLoss: number,
): Swap {
  const a = sqrtAt(lower);
  const b = sqrtAt(upper);
  const [n0, n1] = amountsAt(1, a, b, sqrtAt(tick));
  const sell0 = x0 * n1 > x1 * n0;
  const have = sell0 ? x0 : x1;
  const after = (amountIn: number) => {
    const swap = swapOut(sell0, amountIn, tick, poolLiquidity, fee);
    const left0 = sell0 ? x0 - amountIn : x0 + swap.out;
    const left1 = sell0 ? x1 + swap.out : x1 - amountIn;
    return { swap, left0, left1, loss: 1 - swap.out / ideal(sell0, amountIn, tick, fee) };
  };
  // Selling more helps until the sold token becomes the scarce one.
  let lo = 0;
  let hi = have;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const r = after(mid);
    const s = sqrtAt(r.swap.endTick);
    const [m0, m1] = amountsAt(1, a, b, s);
    const soldIsSpare = sell0 ? r.left0 * m1 > r.left1 * m0 : r.left1 * m0 > r.left0 * m1;
    if (soldIsSpare && r.loss <= maxLoss) lo = mid;
    else hi = mid;
  }
  return { ...after(lo).swap, amountIn: Math.floor(lo) };
}

const ideal = (sell0: boolean, amountIn: number, tick: number, fee: number) =>
  (sell0 ? amountIn * priceAt(tick) : amountIn / priceAt(tick)) * (1 - fee) || 1;

export function liquidityAfter(x0: number, x1: number, swap: Swap, lower: number, upper: number): number {
  const left0 = swap.sell0 ? x0 - swap.amountIn : x0 + swap.out;
  const left1 = swap.sell0 ? x1 + swap.out : x1 - swap.amountIn;
  return fundable(left0, left1, sqrtAt(lower), sqrtAt(upper), sqrtAt(swap.endTick));
}
