// Prepares the Onyx run. Every step first checks whether it is already done.
import { execFileSync, spawn } from "node:child_process";
import { evaluate, query } from "../lib/chain.js";
import { averageTick, getVault, poolState } from "../lib/gena.js";
import { Wallet, type Call } from "./src/wallet.js";
const rpc = "https://rpc.onyx.testnets.gno.land:443", realm = "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena";
const wsl = (cmd: string, input?: string) => execFileSync("wsl.exe", ["-d", "Ubuntu", "--", "bash", "-c", cmd], { input, encoding: "utf8" });
const words = (t: string) => t.split("\n").map((l) => l.trim()).find((l) => [12, 24].includes(l.split(/\s+/).length) && /^[a-z ]+$/.test(l))!;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
async function until<T>(name: string, f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) { try { return await f(); } catch (e) { const m = (e as Error).message; if (i > 150 || !/reach|fetch|50\d|timeout|network|JSON|status code|abort|connect|undefined|ENOTFOUND|EAI_AGAIN|ECONNRESET|getaddrinfo|failed, reason/i.test(m)) throw new Error(name + ": " + m); await sleep(5); } }
}
async function step(name: string, done: () => Promise<boolean>, act: () => Promise<unknown>) {
  for (let i = 0; i < 40; i++) {
    if (await until(name, done)) return log("ok", name);
    try { const r = (await act()) as any; log("sent", name, r?.hash ?? ""); } catch (e) { log("retry", name, (e as Error).message.slice(0, 160)); }
    await sleep(8);
  }
  throw new Error("gave up on " + name);
}
const G = "gno.land/r/gnoswap", W = "gno.land/r/gnoland/wugnot.wugnot", GNS = G + "/gns.GNS", POOL = `${W}:${GNS}:10000`;
import { pricePath } from "../lib/gena.js"; import { chainTime } from "../lib/chain.js"; import { feesAtPace } from "./src/options.js";
import { packageAddress } from "../lib/chain.js";
const poolAddr = await until("addr", () => packageAddress(G + "/pool")), routerAddr = await until("addr", () => packageAddress(G + "/router"));
const devWords = words(wsl("cat ~/.gena-secrets/gena-dev.mnemonic"));
if (!devWords) throw new Error("could not read the dev account");
const agentWords = words(wsl("cat ~/.gena-secrets/gena-agent.mnemonic"));
const dev = await until("wallet", () => Wallet.open(rpc, { MNEMONIC: devWords } as any));
const agent = await until("wallet", () => Wallet.open(rpc, { MNEMONIC: agentWords } as any));
log("owner", dev.address, "agent", agent.address);
const bal = async (t: string, who: string) => Number((await evaluate(rpc, "gno.land/r/nt/grc20reg/v0", `MustGet("${t}").BalanceOf("${who}")`))[0]);
export const native = async (who: string) => Number(/(\d+)ugnot/.exec(await query(rpc, "bank/balances/" + who, ""))?.[1] ?? 0);
const ok = (t: string, to: string, n: number): Call => ({ pkg: t.slice(0, t.lastIndexOf(".")), func: "Approve", args: [to, n] });

import fs from "node:fs";
const NETW = { rpc, realm }, TX = "C:/Users/USER/AppData/Local/Temp/claude/s/930343925616/scratchpad/onyx-txs4.txt";
const note = (n: string, h: string) => { fs.appendFileSync(TX, `${n} ${h}\n`); log("TX", n, h); };
const tick = async () => (await until("tick", () => poolState(NETW, POOL))).tick;
const vault = (id: string) => until("vault", () => getVault(NETW, id));
const owned = async (id: number) => { try { return (await evaluate(rpc, G + "/gnft", `MustOwnerOf("${id}")`))[0]; } catch (e) { if (/reach/.test((e as Error).message)) throw e; return null; } };
async function mine() { const n = Number((await until("supply", () => evaluate(rpc, G + "/gnft", "TotalSupply()")))[0]); const out: number[] = []; for (let i = Math.max(1, n - 15); i <= n + 60; i++) if ((await until("nft", () => owned(i))) === dev.address) out.push(i); return out; }
// Trades are judged by the balance they change, so a lost reply never causes a repeat.
async function trade(name: string, side: 0 | 1, amount: number) {
  const [from, to] = side ? [GNS, W] : [W, GNS]; const b0 = await until("b", () => bal(from, dev.address));
  if (b0 < amount) return log("not enough to trade", b0, amount);
  await step(name, async () => (await bal(from, dev.address)) <= b0 - amount, async () => { const r = await dev.send(ok(from, routerAddr, amount), { pkg: G + "/router", func: "ExactInSingleSwapRoute", args: [from, to, amount, `${from}:${to}:10000`, 0, 0, 9999999999, ""] }); note(name, r.hash); return r; });
}


const ids = ["34", "40"], GAS = 450_000;
const show = async () => { for (const [n, w] of [["owner", dev.address], ["agent", agent.address]]) log(n, "GNOT", await until("b", () => native(w)), "wugnot", await until("b", () => bal(W, w)), "GNS", await until("b", () => bal(GNS, w))); };
async function roundTrip(n: string, size: number) {
  if ((await until("b", () => native(dev.address))) < 2 * GAS) { log("owner is low on GNOT, skipping", n); return false; }
  const g0 = await until("b", () => bal(GNS, dev.address)); await trade(n + " sell", 0, size);
  const g1 = await until("b", () => bal(GNS, dev.address)); await trade(n + " buy", 1, Math.floor((g1 - g0) * 1.01)); log("tick", await tick()); return true;
}
const vaults = async () => Promise.all(ids.map((id) => vault(id)));
await show();
for (const v of await vaults()) log("#" + v.id, "range", v.lower, v.upper, "value", v.value, "period", v.rules.periodSec, "moves", v.history.length, v.live ? "LIVE" : "");
const size = Math.min(3_500_000, Math.floor((await until("b", () => bal(W, dev.address))) * 0.8));
// Vercel has started the agent 11 minutes into each quarter hour. Trade so the price has settled by the next start.
const q = 900_000, next = (t: number) => Math.ceil((t - 660_000) / q) * q + 660_000;
let fire = next(Date.now()); if (fire - Date.now() < 5 * 60_000) fire += q;
log("next agent run about", new Date(fire).toISOString().slice(11, 16), "trading from", new Date(fire - 7 * 60_000).toISOString().slice(11, 16));
await sleep(Math.max(0, (fire - 7 * 60_000 - Date.now()) / 1000));
await roundTrip("trade 1", size); await roundTrip("trade 2", size);
let moved: string[] = [];
for (let i = 0; i < 160 && moved.length === 0; i++) { await sleep(15); moved = (await vaults()).filter((v) => v.live).map((v) => v.id); }
if (moved.length === 0) { log("NO MOVE after about 40 minutes"); await show(); process.exit(0); }
for (const v of await vaults()) if (v.live) log("MOVED #" + v.id, v.live.newLower, v.live.newUpper, "reason:", v.live.reason);
const before = Object.fromEntries((await vaults()).map((v) => [v.id, v.history.length]));
// Keep trading, one round trip about every three minutes, until every move is scored.
for (let i = 0, n = 3; i < 400; i++) {
  const vs = await vaults();
  if (moved.every((id) => vs.find((v) => v.id === id)!.history.length > before[id])) break;
  const open = vs.filter((v) => moved.includes(v.id) && v.live && Date.now() / 1000 < v.live.endsAt - 90);
  if (open.length > 0 && n < 24) await roundTrip(`trade ${n++}`, size).catch((e) => log("trade failed:", (e as Error).message.slice(0, 160)));
  await sleep(open.length > 0 ? 120 : 20);
}
for (const v of await vaults()) if (moved.includes(v.id)) { const m = v.history[v.history.length - 1]; log("RESULT #" + v.id, m.outcome, "managed", m.managed, "alone", m.alone, "agentPaid", m.agentPaid, "ownerPaid", m.ownerPaid); }
await show(); log("END"); process.exit(0);
