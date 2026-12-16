import { useState } from "react";
import { getAgents, getVault, getVaults, type Move, type Vault } from "../../lib/gena";
import { AGENT_LOG, CHAIN, CHAINS, NET, WAITING, switchTo, realmUrl, useChain, useNow } from "./chain";
import { duration, exact, amount, percent, price, short, signed, symbol, when } from "./format";
import { priceAt } from "../../lib/math";
import { Ranges, spanOf } from "./Ranges";
import { send, useAddress, type Call } from "./wallet";

const pair = (v: Vault) => `${symbol(v.token0)} / ${symbol(v.token1)}`;
const quote = (v: Vault) => symbol(v.rules.quoteIs0 ? v.token0 : v.token1);
const unit = (v: Vault) => `${symbol(v.token1)} per ${symbol(v.token0)}`;
const inRange = (v: Vault) => v.tick >= v.lower && v.tick < v.upper;

export function Notice({ error, children }: { error?: string; children?: React.ReactNode }) {
  if (error === WAITING) return <p className="note" role="status">{error} Meanwhile, you can <a href="#/demo">try the demo</a>.</p>;
  return <p className={error ? "note wrong" : "note"} role={error ? "alert" : "status"}>{error ?? children}</p>;
}

export function VaultTable({ limit }: { limit?: number }) {
  const { data, error } = useChain(() => getVaults(NET), "vaults");
  if (!data) return error ? <Notice error={error} /> : <p className="dim">Reading the chain…</p>;
  if (data.length === 0) {
    return <p>No positions yet. <a href="#/deposit">Deposit the first one</a>.</p>;
  }
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr><th>Position</th><th>Range</th><th>Price now</th><th className="n">Value</th><th>Status</th></tr>
        </thead>
        <tbody>
          {data.slice(0, limit).map((v) => (
            <tr key={v.id}>
              <td><a href={`#/positions/${v.id}`}>{pair(v)} #{v.id}</a><br /><span className="dim">{percent(v.fee / 100)} pool</span></td>
              <td>{price(priceAt(v.lower))} to {price(priceAt(v.upper))}</td>
              <td>{price(priceAt(v.tick))}<br /><span className={inRange(v) ? "dim" : "bad"}>{inRange(v) ? "in range" : "out of range"}</span></td>
              <td className="n">{amount(v.value, 2)} {quote(v)}</td>
              <td><Status v={v} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Status({ v }: { v: Vault }) {
  if (v.live) {
    const gap = v.live.managed - v.live.alone;
    return <><span className={gap >= 0 ? "good" : "bad"}>Agent {gap >= 0 ? "ahead" : "behind"}</span> by {exact(Math.abs(gap))} {quote(v)}</>;
  }
  return <>{v.paused ? "Paused by its owner" : "Watched, no move now"}</>;
}

export function Positions() {
  return (
    <main className="page wrap">
      <h1>Positions</h1>
      <p className="intro">GnoSwap positions that agents may manage. Open one to see each decision and how it turned out.</p>
      <VaultTable />
    </main>
  );
}

export function Position({ id }: { id: string }) {
  const { data: v, error, reload } = useChain(() => getVault(NET, id), `vault/${id}`, 10_000);
  const me = useAddress();
  const now = useNow();
  const { run, busy, note, failed } = useAction(reload);
  const gone = /no such vault/.test(error ?? "");
  if (!v || gone) {
    return (
      <main className="page wrap">
        <h1>Position #{id}</h1>
        {error ? <Notice error={gone ? `Gena on ${CHAIN.chainName} does not hold this position. It may have been withdrawn, or be on the other network.` : error} /> : <p className="intro">Reading the chain…</p>}
        {gone && CHAIN.name !== "local" && (
          <p className="row">
            <button className="button quiet" onClick={() => switchTo(CHAIN.name === "mainnet" ? "testnet" : "mainnet")}>
              Look on {CHAINS[CHAIN.name === "mainnet" ? "testnet" : "mainnet"].chainName}
            </button>
          </p>
        )}
      </main>
    );
  }
  const owner = me === v.owner;
  const call = (func: string, ...args: Call["args"]): Call => ({ pkg: NET.realm, func, args: [v.id, ...args] });
  return (
    <main className="page wrap">
      <h1>{pair(v)} #{v.id}</h1>
      <p className="intro">
        {amount(v.value, 2)} {quote(v)} in the {percent(v.fee / 100)} pool, owned by {owner ? "you" : short(v.owner)}.
      </p>

      <PositionBody v={v} now={now} busy={busy} settle={() => run("Settled", call("Settle"))}>
        {note && <Notice error={failed ? note : undefined}>{note}</Notice>}

        {owner && (
          <div className="row">
            <button className="button" disabled={busy} onClick={async () => { if (await run("Withdrawn", call("Withdraw"))) location.hash = "#/positions"; }}>Withdraw position</button>
            <button className="button quiet" disabled={busy} onClick={() => run(v.paused ? "Resumed" : "Paused", call("SetPaused", !v.paused))}>
              {v.paused ? "Resume agents" : "Pause agents"}
            </button>
          </div>
        )}
      </PositionBody>
      <p className="row"><a href={`${realmUrl}:vault/${v.id}`}>See this position on gnoweb</a></p>
    </main>
  );
}

/** The range, the decisions and the rules. Shared with the demo, which has no chain behind it. */
export function PositionBody({ v, now, busy = false, settle, children }: {
  v: Vault; now?: number; busy?: boolean; settle?: () => void; children?: React.ReactNode;
}) {
  const r = v.rules;
  return (
    <>
      {v.live ? (
        <Live v={v} m={v.live} now={now} settle={settle} busy={busy} />
      ) : (
        <Ranges
          bars={[{ label: "Current range", lower: v.lower, upper: v.upper, kind: "agent" }]}
          tick={v.tick} span={spanOf(v.lower, v.upper, v.tick)} unit={unit(v)}
        />
      )}
      {children}

      <h2>Decisions</h2>
      {v.history.length === 0 && !v.live && (
        <p>
          {v.paused ? "Agents are paused." : CHAIN.agentRuns ? <>
            No move in progress. Our agent looks at every position about every 15 minutes and moves only when it
            expects to beat leaving the position alone. Holding is not recorded on-chain, so its reasons for holding
            are in <a href={AGENT_LOG} target="_blank" rel="noreferrer">its public log</a>.
          </> : "No move in progress. An agent will step in when it expects to beat leaving the position alone."}
        </p>
      )}
      <ol className="moves">
        {v.live && <MoveRow v={v} m={v.live} />}
        {[...v.history].reverse().map((m) => <MoveRow key={m.at} v={v} m={m} />)}
      </ol>

      <h2>Owner's rules</h2>
      <dl className="facts">
        <div><dt>Who may move it</dt><dd>{r.agent ? short(r.agent) : "Any bonded agent"}</dd></div>
        <div><dt>Scoring period</dt><dd>{duration(r.periodSec)}</dd></div>
        <div><dt>Share of gain or loss</dt><dd>{percent(r.shareBps)}</dd></div>
        <div><dt>Bond per move</dt><dd>{percent(r.bondBps)}, now {amount(v.bondNeeded)} {quote(v)}</dd></div>
        <div><dt>Range width</dt><dd>{percent(r.minWidth)} to {percent(r.maxWidth)}</dd></div>
        <div><dt>Centre from price</dt><dd>At most {percent(r.maxOffset)}</dd></div>
        <div><dt>Swap slippage</dt><dd>At most {percent(r.slipBps)}</dd></div>
      </dl>
    </>
  );
}

function Live({ v, m, now, settle, busy }: { v: Vault; m: Move; now?: number; settle?: () => void; busy: boolean }) {
  const gap = m.managed - m.alone;
  const left = now === undefined ? undefined : m.endsAt - now;
  const over = left !== undefined && left <= 0;
  return (
    <section className="live">
      <p className="score">Agent is {gap >= 0 ? "ahead" : "behind"} by {exact(Math.abs(gap))} {quote(v)}</p>
      <p className="sub">
        {left === undefined ? "Being scored." : over ? "Time is up. Anyone can settle this move." : `${duration(left)} of scoring left.`}
      </p>
      <Ranges
        bars={[
          { label: "Agent's range", lower: m.newLower, upper: m.newUpper, kind: "agent" },
          { label: "Left alone", lower: m.oldLower, upper: m.oldUpper, kind: "alone" },
        ]}
        tick={v.tick} span={spanOf(m.newLower, m.newUpper, m.oldLower, m.oldUpper, v.tick)} unit={unit(v)}
      />
      <div className="sides">
        <div><span>Managed</span><b>{amount(m.managed)} {quote(v)}</b></div>
        <div><span>Left alone</span><b>{amount(m.alone)} {quote(v)}</b></div>
        <div><span>Bond at stake</span><b>{amount(m.bond)} {quote(v)}</b></div>
        <div><span>If settled like this</span><b>{exact(Math.min(Math.abs(gap) * m.shareBps / 10000, gap < 0 ? m.bond : Infinity))} {quote(v)} to the {gap >= 0 ? "agent" : "owner"}</b></div>
      </div>
      {over && settle && <button className="button main" disabled={busy} onClick={settle}>Settle this move</button>}
    </section>
  );
}

function MoveRow({ v, m }: { v: Vault; m: Move }) {
  const result = {
    "": <span className="dim">Being scored</span>,
    won: <><span className="good">Beat doing nothing</span><br />Agent earned {exact(m.agentPaid)} {quote(v)}</>,
    lost: <><span className="bad">Did worse</span><br />Owner was paid {exact(m.ownerPaid)} {quote(v)}</>,
    even: <>Came out even</>,
    waived: <>Owner left early<br />Nobody was paid</>,
  }[m.outcome];
  return (
    <li>
      <div className="dim">{when(m.at)}<br />{short(m.agent)}</div>
      <div>
        <blockquote>{m.reason}</blockquote>
        <p className="dim">
          {price(priceAt(m.oldLower))} to {price(priceAt(m.oldUpper))} became {price(priceAt(m.newLower))} to {price(priceAt(m.newUpper))}
          {m.outcome && `. Score ${signed(((m.managed - m.alone) / m.alone) * 1e6)}`}
        </p>
      </div>
      <div className="end">{result}</div>
    </li>
  );
}

export function Agents() {
  const { data, error } = useChain(() => getAgents(NET), "agents");
  return (
    <main className="page wrap">
      <h1>Agents</h1>
      <p className="intro">Anyone can run an agent. These records are kept by the contract and cannot be edited.</p>
      {!data ? (error ? <Notice error={error} /> : <p className="dim">Reading the chain…</p>) : data.length === 0 ? (
        <p>No agent has posted a bond yet.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>Agent</th><th className="n">Moves</th><th className="n">Beat doing nothing</th><th className="n">Did worse</th><th className="n">Total score</th></tr></thead>
            <tbody>
              {[...data].sort((a, b) => b.netPpm - a.netPpm).map((a) => (
                <tr key={a.agent}>
                  <td><b>{a.name || "Unnamed agent"}</b><br /><span className="dim" title={a.agent}>{short(a.agent)}</span></td>
                  <td className="n">{a.moves}</td>
                  <td className="n">{a.won}</td>
                  <td className="n">{a.lost}</td>
                  <td className={`n ${a.netPpm < 0 ? "bad" : "good"}`}>{signed(a.netPpm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

/** Runs a wallet transaction and keeps the message to show for it. */
export function useAction(done: () => void) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState(false);
  const run = async (label: string, ...calls: Call[]): Promise<boolean> => {
    setBusy(true);
    setFailed(false);
    setNote("Confirm in Adena.");
    try {
      await send(...calls);
      setNote(`${label}.`);
      done();
      return true;
    } catch (e) {
      setFailed(true);
      setNote((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, note, failed };
}
