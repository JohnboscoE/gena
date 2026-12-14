// Chooses whether to move and where to.

import type { Vault } from "../../lib/gena.js";
import { expectedFees, inRange, type Market, type Option } from "./options.js";
import { byRules, fit, type Decision } from "./rules.js";

const MODEL = process.env.MODEL || "qwen3.8-max";
// Any service with an OpenAI-compatible chat API that supports JSON schemas will do.
const AI_URL = process.env.AI_URL || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";

const SYSTEM = `You manage a liquidity position on GnoSwap, a concentrated-liquidity exchange.

Your pay depends only on one comparison. If you move the range, a contract scores the move after the scoring period. It compares what the position is worth then with what it would have been worth if nobody had touched it. If your move did better you earn a share of the difference. If it did worse you pay the same share from your own bond. Holding costs nothing and earns nothing.

Things that decide the score:
- A position earns trading fees only while the price is inside its range. A narrower range earns more per trade but the price leaves it sooner.
- A move starts behind by its swap cost, costBps. It has to earn that back within the scoring period.
- feesBps estimates what each range would earn in fees over the scoring period, at the pace of trading in the last scoring period, the last hour and the last day. Compare it with costBps plus what the untouched position would earn. If the fees do not cover that at a pace you can defend, hold.
- Once the price is outside the old range, the old position earns nothing, so a new range around the price can win on fees alone.
- A wider option with little swap cost is safer when the price has been travelling.
- If the price comes back into the old range, the untouched position does well and a move that sold at the bottom does badly.

Choose "hold" unless you expect one of the options to finish ahead. The reason is published on-chain next to your result. Write one plain sentence, under 180 characters, that says what you saw and why you chose this. Use only facts from the input.

Answer in JSON: {"choice": an option id or "hold", "reason": your sentence}.`;

export async function decide(v: Vault, m: Market, choices: Option[]): Promise<Decision> {
  if (choices.length === 0) return { option: null, reason: "the owner's rules leave no other range", by: "rules" };
  if (process.env.AI === "off") return byRules(v, m, choices);
  if (!process.env.AI_KEY) throw new Error("set AI_KEY to the model's API key, or AI=off to decide without a model");
  try {
    return await askModel(v, m, choices);
  } catch (e) {
    console.log(`#${v.id} no usable answer from ${MODEL}, using the fixed policy:`, (e as Error).message);
    return byRules(v, m, choices);
  }
}

async function askModel(v: Vault, m: Market, choices: Option[]): Promise<Decision> {
  const ids = ["hold", ...choices.map((_, i) => String(i))];
  const input = {
    position: {
      range: [v.lower, v.upper],
      priceTick: m.tick,
      inRange: inRange(v),
      poolFeePercent: v.fee / 10000,
      feesBpsIfLeftAlone: inRange(v) ? expectedFees(v, m, Number(v.liquidity)) : { atLastPeriodsPace: 0, atLastHoursPace: 0, atLastDaysPace: 0 },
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
    notes: "One tick is 0.01% of price. feePower is fees per unit of trading in range, relative to the current range. Whatever is not invested goes back to the owner and earns nothing. feesBps and costBps are hundredths of a percent of the position.",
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
  const res = await fetch(`${AI_URL}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.AI_KEY}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(120_000),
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
