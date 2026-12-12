// What the agent does without an AI model. The web demo uses this too.

import type { Vault } from "../../lib/gena.js";
import { inRange, travelled, type Market, type Option } from "./options.js";

const MAX_REASON = 200; // bytes, enforced by the realm

export interface Decision {
  option: Option | null; // null to hold
  reason: string;
  by: string; // the model's name, or "rules"
}

/** A fixed policy for running without a model: follow the price once it leaves the range. */
export function byRules(v: Vault, m: Market, choices: Option[]): Decision {
  if (inRange(v)) return { option: null, reason: "price is still in range", by: "rules" };
  const need = travelled(m);
  const roomy = choices.filter((c) => Math.min(c.roomDown, c.roomUp) >= need);
  const pool = roomy.length > 0 ? roomy : choices.slice(-2);
  const option = pool.reduce((best, c) => (c.feePower > best.feePower ? c : best));
  const side = m.tick < v.lower ? "below" : "above";
  const away = m.tick < v.lower ? v.lower - m.tick : m.tick - v.upper;
  const room = need > 0 ? `It leaves room for the ${need} ticks the price recently travelled.` : "The price has been steady.";
  return {
    option,
    reason: `Price is ${away} ticks ${side} the range, so it earns nothing. Moving to a ${option.width} tick range that contains it. ${room}`,
    by: "rules",
  };
}

/** Trims to the realm's byte limit without cutting a character in half. */
export function fit(text: string, max = MAX_REASON): string {
  let s = text.replace(/\s+/g, " ").trim();
  while (new TextEncoder().encode(s).length > max) s = s.slice(0, -1);
  return s;
}
