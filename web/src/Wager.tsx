import { useState } from "react";
import { amounts, priceAt, worth } from "../../lib/math";
import { Ranges } from "./Ranges";

// A worked example with the same comparison the contract makes. The price has
// already left the old range, and an agent has moved to a new one.
const OLD = [13200, 14200] as const;
const NEW = [12400, 13200] as const;
const START = 12800;
const SPAN: [number, number] = [11800, 14600];
const SHARE = 0.2;
const SWAP_COST = 0.007; // half the position swapped at the pool fee, the router fee and some slippage
const FEES = 0.012; // earned by the new range if the price stays in it, as a share of the position

const size = 100; // GNOT
const liquidity = (range: readonly [number, number], value: number) => {
  const [a, b] = amounts(1, range[0], range[1], START);
  return value / worth(a, b, START, true);
};
const oldLiquidity = liquidity(OLD, size);
const newLiquidity = liquidity(NEW, size * (1 - SWAP_COST));
const feeRate = (size * FEES) / newLiquidity;

function outcome(range: readonly [number, number], l: number, tick: number): number {
  const [a, b] = amounts(l, range[0], range[1], tick);
  const inside = tick >= range[0] && tick < range[1];
  return worth(a, b, tick, true) + (inside ? l * feeRate : 0);
}

export function Wager() {
  const [tick, setTick] = useState(START);
  const managed = outcome(NEW, newLiquidity, tick);
  const alone = outcome(OLD, oldLiquidity, tick);
  const gap = managed - alone;
  const f = (n: number) => Math.abs(n).toFixed(2);
  return (
    <figure className="wager">
      <p>
        Try it. A 100 GNOT position fell out of range and an agent moved it. Drag the price to where the scoring period
        ends.
      </p>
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
        <strong>{gap >= 0 ? `Agent earns ${f(gap * SHARE)} GNOT` : `You are paid ${f(gap * SHARE)} GNOT`}</strong>
        <p>
          The managed position is worth {managed.toFixed(2)} GNOT, against {alone.toFixed(2)} left alone.{" "}
          {gap >= 0 ? "The agent takes 20% of what it added." : "20% of the shortfall comes out of the agent's bond."}
        </p>
      </figcaption>
    </figure>
  );
}
