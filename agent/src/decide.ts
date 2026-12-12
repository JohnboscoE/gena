// Chooses whether to move and where to.

import type { Vault } from "../../lib/gena.js";
import { inRange, travelled, type Market, type Option } from "./options.js";

export interface Decision {
  option: Option | null; // null to hold
  reason: string;
  by: string; // the model's name, or "rules"
}

const MODEL = process.env.MODEL || "qwen3.8-max";
// Any service with an OpenAI-compatible chat API that supports JSON schemas will do.
const AI_URL = process.env.AI_URL || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const MAX_REASON = 200; // bytes, enforced by the realm

const SYSTEM = `You manage a liquidity position on GnoSwap, a concentrated-liquidity exchange.

Your pay depends only on one comparison. If you move the range, a contract scores the move after the scoring period. It compares what the position is worth then with what it would have been worth if nobody had touched it. If your move did better you earn a share of the difference. If it did worse you pay the same share from your own bond. Holding costs nothing and earns nothing.

Things that decide the score:
- A position earns trading fees only while the price is inside its range. A narrower range earns more per trade but the price leaves it sooner.
- A move starts behind by its swap cost. It has to earn that back within the scoring period.
- Once the price is outside the old range, the old position earns nothing, so a new range around the price can win on fees alone.
- A wider option with little swap cost is safer when the price has been travelling.
- If the price comes back into the old range, the untouched position does well and a move that sold at the bottom does badly.

Choose "hold" unless you expect one of the options to finish ahead. The reason is published on-chain next to your result. Write one plain sentence, under 180 characters, that says what you saw and why you chose this. Use only facts from the input.

Answer in JSON: {"choice": an option id or "hold", "reason": your sentence}.`;

export async function decide(v: Vault, m: Market, choices: Option[]): Promise<Decision> {
  if (choices.length === 0) return { option: null, reason: "the owner's rules leave no other range", by: "rules" };
  if (process.env.AI === "off") return byRules(v, m, choices);
  return askModel(v, m, choices);
}

async function askModel(v: Vault, m: Market, choices: Option[]): Promise<Decision> {
  const ids = ["hold", ...choices.map((_, i) => String(i))];
  const input = {
    position: {
      range: [v.lower, v.upper],
      priceTick: m.tick,
      inRange: inRange(v),
      poolFeePercent: v.fee / 10000,
      shareOfActiveLiquidityPercent: inRange(v) ? Number(((Number(v.liquidity) / m.liquidity) * 100).toFixed(1)) : 0,
    },
    scoringPeriodMinutes: v.rules.periodSec / 60,
    yourShareOfGainOrLossPercent: v.rules.shareBps / 100,
    averageTickOverLastSeconds: m.past,
    options: choices.map((c, i) => ({ id: String(i), ...c })),
    earlierMovesOnThisPosition: v.history.slice(-5).map((h) => ({
      from: [h.oldLower, h.oldUpper], to: [h.newLower, h.newUpper], outcome: h.outcome,
      scorePercent: Number((((h.managed - h.alone) / h.alone) * 100).toFixed(3)),
    })),
    notes: "One tick is 0.01% of price. feePower is fees per unit of trading in range, relative to the current range. Whatever is not invested goes back to the owner and earns nothing.",
  };

  const answer = await ask(JSON.stringify(input), {
    type: "object",
    properties: { choice: { type: "string", enum: ids }, reason: { type: "string" } },
    required: ["choice", "reason"],
    additionalProperties: false,
  }) as { choice?: unknown; reason?: unknown };
  if (typeof answer.choice !== "string" || !ids.includes(answer.choice)) throw new Error(`model chose an unknown option: ${answer.choice}`);
  if (typeof answer.reason !== "string" || !answer.reason.trim()) throw new Error("model gave no reason");
  return {
    option: answer.choice === "hold" ? null : choices[Number(answer.choice)],
    reason: fit(answer.reason),
    by: MODEL,
  };
}

async function ask(input: string, schema: object): Promise<unknown> {
  if (!process.env.AI_KEY) throw new Error("set AI_KEY to the model's API key, or AI=off to decide without a model");
  const res = await fetch(`${AI_URL}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.AI_KEY}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({
      model: MODEL,
      reasoning_effort: "low", // at full effort Qwen takes minutes, and the price moves on
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: input }],
      response_format: { type: "json_schema", json_schema: { name: "decision", strict: true, schema } },
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`model request failed (${res.status}): ${body.slice(0, 300)}`);
  const choice = JSON.parse(body).choices[0];
  if (choice.finish_reason !== "stop") throw new Error(`model stopped early: ${choice.finish_reason}`);
  return JSON.parse(choice.message.content);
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
