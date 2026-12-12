// The story the landing page plays: the price leaves a range, an agent moves it,
// the move is scored, somebody is paid. Rounds alternate between a win and a loss.
import { FEES, SIZE, SWAP_COST, holds, liquidityFor, valueOf, type Range } from "./example";

export const OLD: Range = [13200, 14200];
export const NEW: Range = [12400, 13200];
const HOME = 13650;
const AWAY = 12800;

export const STEP = 0.05; // seconds per sample
export const SCORING = 9; // seconds
const HOLD = 0.7; // seconds the button has to be held
const WAIT = 5; // seconds out of range before the agent moves by itself
const KEPT = 600; // samples

export type Phase = "earning" | "out" | "scoring" | "settled";

export interface Sim {
  phase: Phase;
  t: number; // seconds in this phase
  clock: number;
  round: number;
  tick: number;
  trail: number[]; // newest last
  sinceMove: number; // samples since the agent's range was opened
  held: number; // how far the button is pressed, 0 to 1
  liquidity: number; // of the agent's range
  aloneFees: number;
  managedFees: number;
  alone: number; // values in GNOT, fees included
  managed: number;
}

const oldLiquidity = liquidityFor(OLD, SIZE, HOME);

export function start(round = 0): Sim {
  let s: Sim = {
    phase: "earning", t: 0, clock: 0, round, tick: HOME, trail: [], sinceMove: 0, held: 0,
    liquidity: 0, aloneFees: 0, managedFees: 0, alone: SIZE, managed: SIZE,
  };
  for (let i = 0; i < KEPT; i++) s = { ...step(s, false), t: 0 }; // fills the chart
  return s;
}

const wins = (round: number) => round % 2 === 0;

/** Where the price is heading. Winning rounds stay near the new range, losing ones go back to the old. */
function target(s: Sim): number {
  switch (s.phase) {
    case "earning": return s.t > 3 ? AWAY : HOME;
    case "out": return AWAY;
    case "scoring": return wins(s.round) || s.t < 2.5 ? AWAY : HOME;
    case "settled": return wins(s.round) && s.t < 4.5 ? AWAY : HOME;
  }
}

export function step(s: Sim, pressing: boolean): Sim {
  const clock = s.clock + STEP;
  const wobble = 110 * Math.sin(clock * 2.1) + 90 * Math.sin(clock * 4.7 + 1) + 130 * Math.sin(clock * 9.3 + 2);
  const tick = s.tick + (target(s) + wobble - s.tick) * 0.065;
  const next: Sim = {
    ...s, clock, tick,
    t: s.t + STEP,
    trail: [...s.trail.slice(1 - KEPT), tick],
    sinceMove: s.sinceMove + 1,
    held: s.phase === "out" && pressing ? Math.min(1, s.held + STEP / HOLD) : Math.max(0, s.held - STEP / 0.3),
  };
  switch (s.phase) {
    case "earning":
      return holds(OLD, tick) ? next : { ...next, phase: "out", t: 0 };
    case "out":
      return next.held >= 1 || next.t > WAIT ? move(next) : next;
    case "scoring": {
      const perStep = ((SIZE * FEES) / SCORING / s.liquidity) * STEP; // per unit of liquidity
      if (holds(NEW, tick)) next.managedFees += s.liquidity * perStep;
      if (holds(OLD, tick)) next.aloneFees += oldLiquidity * perStep;
      next.managed = valueOf(NEW, s.liquidity, tick) + next.managedFees;
      next.alone = valueOf(OLD, oldLiquidity, tick) + next.aloneFees;
      return next.t >= SCORING ? { ...next, phase: "settled", t: 0 } : next;
    }
    case "settled":
      return s.t > 7.5 ? { ...next, phase: "earning", t: 0, round: s.round + 1 } : next;
  }
}

/** The agent takes the old position, pays to swap, and opens the new range. */
export function move(s: Sim): Sim {
  const alone = valueOf(OLD, oldLiquidity, s.tick);
  const managed = alone * (1 - SWAP_COST);
  return {
    ...s, phase: "scoring", t: 0, held: 0, sinceMove: 0, alone, managed,
    liquidity: liquidityFor(NEW, managed, s.tick), aloneFees: 0, managedFees: 0,
  };
}

/** Plays ahead to the end of a round, for visitors who prefer no motion. */
export function settled(round: number): Sim {
  let s = start(round);
  while (s.phase !== "settled") s = step(s, false);
  return s;
}
