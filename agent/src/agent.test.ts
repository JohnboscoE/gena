import assert from "node:assert/strict";
import { test } from "node:test";
import { packageAddress, reason } from "../../lib/chain.js";
import { readPath, type Vault } from "../../lib/gena.js";
import { amounts, liquidityAfter, sizeSwap, swapOut, worth } from "../../lib/math.js";
import { decide } from "./decide.js";
import { feesAtPace, options, type Market } from "./options.js";
import { byRules, fit } from "./rules.js";

const near = (a: number, b: number, tolerance: number) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not near ${b}`);

const vault = (over: Partial<Vault> = {}): Vault => ({
  id: "1", owner: "", poolKey: "", token0: "a", token1: "b", fee: 10000, lower: -600, upper: 600,
  rules: {
    rev: 1, agent: "", quoteIs0: true, maxOffset: 1000, minWidth: 400, maxWidth: 20000,
    slipBps: 100, periodSec: 600, shareBps: 2000, bondBps: 500,
  },
  paused: false, moveCount: 0, tick: -900, liquidity: 1_000_000_000n, value: 0, bondNeeded: 0, live: null, history: [],
  ...over,
});
const market = (over: Partial<Market> = {}): Market => ({
  tick: -900, average: -900, liquidity: 50_000_000_000, spacing: 200, past: [{ seconds: 60, tick: -900 }, { seconds: 86400, tick: -300 }],
  ...over,
});

test("package addresses match the chain", async () => {
  assert.equal(await packageAddress("gno.land/r/gnoswap/pool"), "g1dexaf6aqkkyr9yfy9d5up69lsn7ra80af34g5v");
  assert.equal(await packageAddress("gno.land/r/gnoswap/router"), "g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp");
  assert.equal(await packageAddress("gno.land/r/gnoswap/position"), "g1y3uyaa63sjxvah2cx3c2usavwvx97kl8m2v7ye");
});

test("a position is one-sided outside its range", () => {
  const [below0, below1] = amounts(1e9, -600, 600, -900);
  assert.ok(below0 > 0 && below1 === 0);
  const [above0, above1] = amounts(1e9, -600, 600, 900);
  assert.ok(above0 === 0 && above1 > 0);
});

test("a swap moves the price the right way and costs at least the fee", () => {
  const down = swapOut(true, 1e6, 0, 1e9, 0.01);
  assert.ok(down.endTick < 0 && down.out < 990_000);
  const up = swapOut(false, 1e6, 0, 1e9, 0.01);
  assert.ok(up.endTick > 0);
  near(up.out, down.out, 1);
});

test("the sized swap leaves almost nothing over", () => {
  const swap = sizeSwap(1e8, 0, -400, 400, 0, 1e13, 0.003, 0.01);
  assert.equal(swap.sell0, true);
  near(swap.amountIn, 5e7, 2e5);
  const l = liquidityAfter(1e8, 0, swap, -400, 400);
  const [used0, used1] = amounts(l, -400, 400, 0);
  assert.ok(worth(used0, used1, 0, true) > 0.995e8);
});

test("the sized swap respects the loss limit in a thin pool", () => {
  const swap = sizeSwap(1e8, 0, -400, 400, 0, 1e9, 0.003, 0.005);
  assert.ok(1 - swap.out / (swap.amountIn * 0.997) <= 0.0051);
});

test("options stay inside the owner's rules", () => {
  const found = options(vault(), market());
  assert.ok(found.length > 1);
  for (const o of found) {
    assert.ok(o.width >= 400 && o.width <= 20000);
    assert.ok(o.lower % 200 === 0 && o.upper % 200 === 0);
    assert.ok(Math.abs((o.lower + o.upper) / 2 + 900) <= 1000);
  }
  assert.ok(found[0].feePower > found[found.length - 1].feePower, "narrower ranges earn more per trade");
  const strict = vault();
  strict.rules = { ...strict.rules, minWidth: 100, maxWidth: 300 };
  assert.equal(options(strict, market()).length, 0);
});

test("in a thin pool one option suits the tokens already held", () => {
  const found = options(vault(), market({ liquidity: 1_000_000_000 }));
  const centred = found.find((o) => o.width === 800 && (o.lower + o.upper) / 2 === -800)!;
  const fitted = found.find((o) => o.width === 800 && o !== centred)!;
  assert.ok(fitted.investedPercent > centred.investedPercent);
  assert.ok(fitted.roomDown > 0 && fitted.roomUp > 0);
});

test("the fixed policy holds in range and follows the price out of it", () => {
  const m = market({ tick: 0, average: 0 });
  assert.equal(byRules(vault({ tick: 0 }), m, options(vault({ tick: 0 }), m)).option, null);
  const out = byRules(vault(), market(), options(vault(), market()));
  assert.ok(out.option && out.option.roomUp >= 600, "leaves room for the recent 600 tick travel");
});

test("reasons fit the realm's limit", () => {
  assert.equal(fit("  a \n b  "), "a b");
  assert.ok(new TextEncoder().encode(fit("é".repeat(300))).length <= 200);
});

test("node errors are reduced to the useful line", () => {
  assert.equal(reason("x", 'VM panic: refused: vault is paused\nstack'), "refused: vault is paused");
});

test("the model can only pick an option it was given", async (t) => {
  const v = vault();
  const m = market();
  const choices = options(v, m);
  let sent: any;
  const answer = (content: object) => t.mock.method(globalThis, "fetch", async (_: unknown, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] });
  });
  process.env.AI_KEY = "test";
  delete process.env.AI;

  answer({ choice: "0", reason: "The price left the range." });
  assert.deepEqual((await decide(v, m, choices)).option, choices[0]);
  assert.deepEqual(sent.response_format.json_schema.schema.properties.choice.enum, ["hold", ...choices.map((_, i) => String(i))]);

  answer({ choice: "hold", reason: "Moving costs too much." });
  assert.equal((await decide(v, m, choices)).option, null);

  answer({ choice: "99", reason: "Trust me." });
  assert.equal((await decide(v, m, choices)).by, "rules");
});

test("the fixed policy takes over when the model cannot be reached", async (t) => {
  const v = vault();
  const m = market();
  process.env.AI_KEY = "test";
  delete process.env.AI;
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async () => new Response("quota used up", { status: 429 }));
  assert.deepEqual(await decide(v, m, options(v, m)), byRules(v, m, options(v, m)));
  delete process.env.AI_KEY;
  await assert.rejects(decide(v, m, options(v, m)), /AI_KEY/, "a missing key is a setup mistake");
});

test("the price path is read back from the pool's records", () => {
  // Tick 100 for 10 s, then -50 for 20 s, then 30 until now. Records can wrap around.
  assert.deepEqual(readPath([1030, 0, 1000, 0, 1010, 1000], 30), [
    { from: 1000, tick: 100 }, { from: 1010, tick: -50 }, { from: 1030, tick: 30 },
  ]);
  assert.deepEqual(readPath([], 30), []);
});

test("the fee estimate matches what a trade pays", () => {
  const down = swapOut(true, 5e7, 0, 1e9, 0.01); // pays 5e5 in fees to a pool of 1e9
  const path = [{ from: 1000, tick: 0 }, { from: 1300, tick: down.endTick }];
  const v = vault({ tick: down.endTick, liquidity: 1n }); // out of the way
  const m = market({ tick: down.endTick, liquidity: 9e8, path, now: 1600 });
  near(feesAtPace(v, { ...m, liquidity: 1e9 }, 1, 600)! * 1e9, 5e5, 5e3);
  // Splitting the same trade with 1e8 of new liquidity earns it a tenth.
  near(feesAtPace(v, { ...m, liquidity: 1e9 }, 1e9 / 9, 600)!, 5e4, 1e3);
  // Half the time at the same trading is twice the pace.
  near(feesAtPace(v, { ...m, liquidity: 1e9 }, 1, 400)! * 1e9, 5e5 * 1.5, 1e4);
});

test("a quiet pool promises no fees", () => {
  const v = vault({ tick: 0 });
  const quiet = market({ tick: 0, average: 0, path: [{ from: 1000, tick: 0 }], now: 5000 });
  for (const o of options(v, quiet)) assert.deepEqual(o.feesBps, { atLastPeriodsPace: 0, atLastHoursPace: 0, atLastDaysPace: 0 });
  assert.equal(options(v, market({ tick: 0, average: 0 }))[0].feesBps, undefined);
});
