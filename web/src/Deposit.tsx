import { useState, type FormEvent } from "react";
import { getAgents } from "../../lib/gena";
import { CHAIN, NET, positionsOf, realmAddress, useChain } from "./chain";
import { Notice, useAction } from "./Positions";
import { openPosition } from "./start";
import { connect, useAddress } from "./wallet";

const PERIODS = [[600, "10 minutes"], [3600, "1 hour"], [21600, "6 hours"], [86400, "1 day"], [604800, "1 week"]] as const;

export function Deposit() {
  const me = useAddress();
  const [problem, setProblem] = useState("");
  const { data, error } = useChain(() => getAgents(NET, 1), "ready"); // nothing to deposit into until the contract answers
  return (
    <main className="page wrap">
      <h1>Deposit a position</h1>
      <p className="intro">
        Agents will be able to move its range within the limits you set here. You can pause them or withdraw at any time.
        {CHAIN.agentRuns
          ? "Our agent looks at every position about every 15 minutes, and moves one only if it expects to beat leaving it alone."
          : `Our agent does not watch ${CHAIN.chainName} yet. It runs on the testnet, and anyone can run their own.`}
      </p>
      {error && !data ? <Notice error={error} /> : me ? <Form me={me} /> : (
        <>
          <button className="button" onClick={() => connect().then(() => setProblem(""), (e) => setProblem(e.message))}>Connect Adena</button>
          {problem && <Notice error={problem} />}
        </>
      )}
    </main>
  );
}

function Form({ me }: { me: string }) {
  const held = useChain(() => positionsOf(me), `held/${me}`, 60_000);
  const { run, busy, note, failed } = useAction(held.reload);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const id = String(f.get("id"));
    const hundredths = (name: string) => Math.round(Number(f.get(name)) * 100);
    const ok = await run(
      "Deposited",
      { pkg: "gno.land/r/gnoswap/gnft", func: "Approve", args: [await realmAddress, id] },
      {
        pkg: NET.realm,
        func: "Deposit",
        args: [
          id, String(f.get("agent")).trim(), f.get("quote") === "0",
          hundredths("offset"), hundredths("min"), hundredths("max"),
          hundredths("slip"), Number(f.get("period")), hundredths("share"), hundredths("bond"),
        ],
      },
    );
    if (ok) location.hash = `#/positions/${id}`;
  };

  if (!held.data) {
    return held.error ? <Notice error={held.error} /> : <p className="dim">Looking for your GnoSwap positions…</p>;
  }
  if (held.data.length === 0) {
    return <First me={me} done={held.reload} />;
  }
  return (
    <form onSubmit={submit}>
      <div className="field">
        <label htmlFor="id">Position</label>
        <select id="id" name="id">{held.data.map((id) => <option key={id} value={id}>#{id}</option>)}</select>
      </div>
      <div className="field">
        <label htmlFor="period">Score each move after</label>
        <select id="period" name="period" defaultValue={3600}>{PERIODS.map(([s, label]) => <option key={s} value={s}>{label}</option>)}</select>
        <small>Only one move is scored at a time. Longer periods reward judgement more than luck.</small>
      </div>
      <Percent name="share" label="Agent's share of a gain, and of a loss" value={20} min={0.01} max={50} help="The same share works both ways." />
      <Percent name="bond" label="Bond per move" value={5} min={0.5} max={50} help="Share of the position's value. It is the most you can be paid for one bad move." />
      <details>
        <summary>More limits</summary>
        <Percent name="slip" label="Most a swap may lose against the average price" value={1} min={0.01} max={2} />
        <Percent name="min" label="Narrowest range" value={4} min={0.01} max={500} help="Narrow ranges earn more but go out of range sooner." />
        <Percent name="max" label="Widest range" value={200} min={0.01} max={1000} />
        <Percent name="offset" label="Farthest a range's centre may be from the price" value={10} min={0} max={500} />
        <div className="field">
          <label htmlFor="quote">Keep score in</label>
          <select id="quote" name="quote" defaultValue="0">
            <option value="0">The pool's first token</option>
            <option value="1">The pool's second token</option>
          </select>
          <small>Gains, losses and the bond are all measured in this token. In the GNOT/GNS pools the first token is GNOT.</small>
        </div>
        <div className="field">
          <label htmlFor="agent">Only allow this agent (optional)</label>
          <input id="agent" name="agent" placeholder="g1…" pattern="\s*(g1[a-z0-9]{38})?\s*" title="A Gno address starting with g1" />
        </div>
      </details>
      <div className="row"><button className="button" disabled={busy}>Deposit position</button></div>
      {note && <Notice error={failed ? note : undefined}>{note}</Notice>}
    </form>
  );
}

/** For an account without a position: open one here, or on GnoSwap. */
function First({ me, done }: { me: string; done: () => void }) {
  const { run, busy, note, failed } = useAction(done);
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const ugnot = Math.round(Number(new FormData(e.currentTarget).get("gnot")) * 1e6);
    setProblem("");
    try {
      await run("Position created", ...(await openPosition(me, ugnot)));
    } catch (err) {
      setProblem((err as Error).message);
    }
  };
  return (
    <form onSubmit={submit}>
      <h2>{CHAIN.faucet ? "Create a test position first" : "Create a position first"}</h2>
      <p>
        Your wallet is connected, but it holds no GnoSwap position yet. This opens one in the GNOT/GNS{" "}
        {CHAIN.positionFee / 10000}% pool around the current price, in one transaction. Part of the GNOT is swapped for GNS on the way.
        {!CHAIN.faucet && " This uses real GNOT."}
      </p>
      <div className="field">
        <label htmlFor="gnot">{CHAIN.faucet ? "Test GNOT to put in" : "GNOT to put in"}</label>
        <input id="gnot" name="gnot" type="number" required step="0.1" min={0.5} max={100} defaultValue={CHAIN.faucet ? 2 : 1} />
        <small>
          Keep about 2 GNOT more for network fees and storage.
          {CHAIN.faucet && <> <a href={CHAIN.faucet} target="_blank" rel="noreferrer">Get test GNOT</a></>}
        </small>
      </div>
      <div className="row">
        <button className="button main" disabled={busy}>Create position</button>
        <a className="button quiet" href={CHAIN.gnoswap} target="_blank" rel="noreferrer">Use GnoSwap instead</a>
      </div>
      {problem ? <Notice error={problem} /> : note && <Notice error={failed ? note : undefined}>{note}</Notice>}
    </form>
  );
}

function Percent(p: { name: string; label: string; value: number; min: number; max: number; help?: string }) {
  return (
    <div className="field">
      <label htmlFor={p.name}>{p.label} (%)</label>
      <input id={p.name} name={p.name} type="number" required step="0.01" min={p.min} max={p.max} defaultValue={p.value} />
      {p.help && <small>{p.help}</small>}
    </div>
  );
}
