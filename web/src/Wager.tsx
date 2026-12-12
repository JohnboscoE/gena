import { useState } from "react";
import { priceAt } from "../../lib/math";
import { FEES, SIZE, SWAP_COST, holds, liquidityFor, payout, valueOf, type Range } from "./example";
import { Ranges } from "./Ranges";

// The price has already left the old range, and an agent has moved to a new one.
const OLD: Range = [13200, 14200];
const NEW: Range = [12400, 13200];
const START = 12800;
const SPAN: [number, number] = [11800, 14600];

const oldLiquidity = liquidityFor(OLD, SIZE, START);
const newLiquidity = liquidityFor(NEW, SIZE * (1 - SWAP_COST), START);
const feeRate = (SIZE * FEES) / newLiquidity;

const outcome = (r: Range, liquidity: number, tick: number) =>
  valueOf(r, liquidity, tick) + (holds(r, tick) ? liquidity * feeRate : 0);

export function Wager() {
  const [tick, setTick] = useState(START);
  const managed = outcome(NEW, newLiquidity, tick);
  const alone = outcome(OLD, oldLiquidity, tick);
  const gap = managed - alone;
  const paid = payout(gap).toFixed(2);
  return (
    <figure className="wager">
      <Ranges
        bars={[
          { label: "Agent's range", lower: NEW[0], upper: NEW[1], kind: "agent" },
          { label: "Left alone", lower: OLD[0], upper: OLD[1], kind: "alone" },
        ]}
        tick={tick}
        span={SPAN}
        unit="GNS per GNOT"
      />
      <input
        className="slider" type="range" min={SPAN[0]} max={SPAN[1]} step={10} value={tick}
        onChange={(e) => setTick(Number(e.target.value))}
        aria-label="Price at the end of the scoring period"
        aria-valuetext={`${priceAt(tick).toFixed(2)} GNS per GNOT`}
      />
      <figcaption className="verdict" aria-live="polite">
        <strong>{gap >= 0 ? `Agent earns ${paid} GNOT` : `You are paid ${paid} GNOT`}</strong>
        <p>
          The managed position is worth {managed.toFixed(2)} GNOT, against {alone.toFixed(2)} left alone.{" "}
          {gap >= 0 ? "The agent takes 20% of what it added." : "20% of the shortfall comes out of the agent's bond."}
        </p>
      </figcaption>
    </figure>
  );
}
