// The whole cycle without a wallet or a chain: the same page, the agent's own
// rules, and the same comparison the contract makes, on made-up prices.

import { useEffect, useState } from "react";
import type { Move, Vault } from "../../lib/gena";
import { amounts, liquidityAfter, priceAt, swapOut, worth } from "../../lib/math";
import { options } from "../../agent/src/options";
import { byRules } from "../../agent/src/rules";
import { liquidityFor } from "./example";
import { exact, price } from "./format";
import { Notice, PositionBody } from "./Positions";

const HOME = 13700;
const SPAN = [11900, 15500] as const;
const SIZE = 100_000_000; // 100 GNOT
const POOL_LIQUIDITY = 60_000_000_000; // everyone else's
const FEES = 0.04; // what the starting range earns over a whole period in range, as a share of the position
const PERIOD = 86400; // a day
const FAST = 4320; // demo seconds per real second
const FEE = 0.01;
const ROUTER_FEE = 0.0015;
const YOU = "g1youyouyouyouyouyouyouyouyouyouyouyouyo";
const AGENT = "g1agentagentagentagentagentagentagentage";

const range = [13200, 14200] as const;
const startLiquidity = liquidityFor(range, SIZE, HOME);
const feesPerSecond = (SIZE * FEES) / PERIOD / startLiquidity; // per unit of liquidity in range

interface State {
  v: Vault;
  clock: number;
  aloneFees: number;
  managedFees: number;
  said: string;
}

const valueIn = (lower: number, upper: number, liquidity: number, tick: number) =>
  worth(...amounts(liquidity, lower, upper, tick), tick, true);

function priced(v: Vault, tick: number): Vault {
  const value = valueIn(v.lower, v.upper, Number(v.liquidity), tick);
  return { ...v, tick, value, bondNeeded: (value * v.rules.bondBps) / 10000 };
}

function fresh(): State {
  const v: Vault = {
    id: "demo", owner: YOU, poolKey: "", token0: "gno.land/r/gnoland/wugnot.wugnot", token1: "gno.land/r/gnoswap/gns.GNS",
    fee: FEE * 1e6, lower: range[0], upper: range[1],
    rules: {
      rev: 1, agent: "", quoteIs0: true, maxOffset: 1000, minWidth: 400, maxWidth: 20000,
      slipBps: 100, periodSec: PERIOD, shareBps: 2000, bondBps: 500,
    },
    paused: false, moveCount: 0, tick: HOME, liquidity: BigInt(Math.round(startLiquidity)), value: 0, bondNeeded: 0, live: null, history: [],
  };
  return { v: priced(v, HOME), clock: Math.floor(Date.now() / 1000), aloneFees: 0, managedFees: 0, said: "" };
}

/** Values both versions of the position at the current price. */
function scored(s: State): State {
  const m = s.v.live;
  if (!m) return s;
  const managed = valueIn(m.newLower, m.newUpper, Number(m.newLiq), s.v.tick) + worth(m.back0, m.back1, s.v.tick, true) + s.managedFees;
  const alone = valueIn(m.oldLower, m.oldUpper, Number(m.oldLiq), s.v.tick) + s.aloneFees;
  return { ...s, v: { ...s.v, live: { ...m, managed, alone } } };
}

const toPrice = (s: State, tick: number): State => scored({ ...s, said: "", v: priced(s.v, tick) });

function pass(s: State, seconds: number): State {
  const m = s.v.live;
  if (!m) return { ...s, clock: s.clock + seconds };
  const step = Math.min(seconds, Math.max(m.endsAt - s.clock, 0));
  const earns = (lower: number, upper: number, liquidity: bigint) =>
    s.v.tick >= lower && s.v.tick < upper ? Number(liquidity) * feesPerSecond * step : 0;
  return scored({
    ...s,
    clock: s.clock + step,
    managedFees: s.managedFees + earns(m.newLower, m.newUpper, m.newLiq),
    aloneFees: s.aloneFees + earns(m.oldLower, m.oldUpper, m.oldLiq),
  });
}

/** Asks the agent's fixed policy, the one it uses when no AI model is set up. */
function ask(s: State): State {
  const { v } = s;
  const own = Number(v.liquidity);
  const inside = v.tick >= v.lower && v.tick < v.upper;
  const market = {
    tick: v.tick, average: v.tick, liquidity: POOL_LIQUIDITY + (inside ? own : 0), spacing: 200,
    past: [{ seconds: 60, tick: v.tick }, { seconds: 86400, tick: Math.round((v.lower + v.upper) / 2) }],
  };
  const choice = byRules(v, market, options(v, market));
  const o = choice.option;
  if (!o) return { ...s, said: `The agent holds: ${choice.reason}.` };

  const [x0, x1] = amounts(own, v.lower, v.upper, v.tick);
  const swap = swapOut(o.sell0, o.amountIn, v.tick, POOL_LIQUIDITY, FEE);
  swap.out *= 1 - ROUTER_FEE;
  const liquidity = liquidityAfter(x0, x1, swap, o.lower, o.upper);
  const [used0, used1] = amounts(liquidity, o.lower, o.upper, swap.endTick);
  const move: Move = {
    agent: AGENT, reason: choice.reason, at: s.clock, endsAt: s.clock + PERIOD,
    oldLower: v.lower, oldUpper: v.upper, newLower: o.lower, newUpper: o.upper,
    oldLiq: v.liquidity, newLiq: BigInt(Math.floor(liquidity)),
    sell0: o.sell0, swapIn: o.amountIn, swapOut: swap.out,
    back0: Math.max(x0 + (o.sell0 ? -o.amountIn : swap.out) - used0, 0),
    back1: Math.max(x1 + (o.sell0 ? swap.out : -o.amountIn) - used1, 0),
    bond: v.bondNeeded, shareBps: v.rules.shareBps,
    outcome: "", settledAt: 0, priceTick: 0, managed: 0, alone: 0, agentPaid: 0, ownerPaid: 0,
  };
  const moved = { ...v, lower: o.lower, upper: o.upper, liquidity: move.newLiq, moveCount: v.moveCount + 1, live: move };
  return scored({ ...s, v: priced(moved, v.tick), aloneFees: 0, managedFees: 0, said: "" });
}

function settle(s: State): State {
  const m = s.v.live;
  if (!m) return s;
  const gap = m.managed - m.alone;
  const share = (Math.abs(gap) * m.shareBps) / 10000;
  const done: Move = {
    ...m, settledAt: s.clock, priceTick: s.v.tick, outcome: gap >= 0 ? "won" : "lost",
    agentPaid: gap >= 0 ? share : 0, ownerPaid: gap < 0 ? Math.min(share, m.bond) : 0,
  };
  const said = gap >= 0 ? `The agent beat doing nothing and earned ${exact(done.agentPaid)} GNOT.` : `The agent did worse, so its bond paid you ${exact(done.ownerPaid)} GNOT.`;
  return { ...s, said, v: { ...s.v, live: null, history: [...s.v.history, done] } };
}

export function Demo() {
  const [s, set] = useState(fresh);
  const { v } = s;
  const m = v.live;
  const over = m !== null && s.clock >= m.endsAt;
  const inside = v.tick >= v.lower && v.tick < v.upper;

  useEffect(() => {
    if (!m || over) return;
    const id = setInterval(() => set((now) => pass(now, FAST / 5)), 200);
    return () => clearInterval(id);
  }, [m === null, over]);

  const [title, help] = !m
    ? inside
      ? ["Your position is earning fees", "Drag the price out of the range, up or down, and see what happens."]
      : ["The price left your range", "Your position earns nothing now. Ask the agent what it would do."]
    : over
      ? ["Time is up", "Anyone can settle now. The contract compares both versions and pays one side."]
      : ["The agent moved, and the contract is keeping score", "A day passes in 20 seconds. Keep dragging the price to help the agent or hurt it."];

  return (
    <main className="page wrap">
      <h1>Try Gena without a wallet</h1>
      <p className="intro">
        You own a 100 GNOT position. Prices and fees here are made up and nothing is sent to a chain, but the agent
        follows its real fixed rules and the score is worked out the way the contract does it.
      </p>
      <section className="board console">
        <h2>{title}</h2>
        <p>{help}</p>
        <label htmlFor="price">Price: <b>{price(priceAt(v.tick))} GNS per GNOT</b></label>
        <input
          id="price" className="slider" type="range" min={SPAN[0]} max={SPAN[1]} step={10} value={v.tick}
          disabled={over} onChange={(e) => { const t = Number(e.target.value); set((now) => toPrice(now, t)); }}
        />
        <div className="row">
          {!m && <button className="button main" onClick={() => set(ask)}>Ask the agent</button>}
          {m && !over && <button className="button" onClick={() => set((now) => pass(now, PERIOD))}>Skip to the end</button>}
          {over && <button className="button main" onClick={() => set(settle)}>Settle this move</button>}
          <button className="button quiet" onClick={() => set(fresh())}>Start again</button>
        </div>
        {s.said && <Notice>{s.said}</Notice>}
      </section>
      <PositionBody v={v} now={s.clock} />
    </main>
  );
}
