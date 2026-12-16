import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "@fontsource/alegreya-sans/800.css";
import "@fontsource/alegreya-sans/900.css";
import "./style.css";
import { CHAIN, CHAINS, CHAIN_NAME, REPO, realmUrl, switchTo, type NetName } from "./chain";
import { Demo } from "./Demo";
import { Deposit } from "./Deposit";
import { short } from "./format";
import { Landing } from "./Landing";
import { Agents, Position, Positions } from "./Positions";
import { connect, disconnect, useAddress } from "./wallet";

function useRoute(): string {
  const read = () => location.hash.replace(/^#\/?/, "");
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const go = () => {
      setRoute(read());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return route;
}

const LINKS = [["demo", "Demo"], ["positions", "Positions"], ["agents", "Agents"], ["deposit", "Deposit"]] as const;

function App() {
  const route = useRoute();
  const me = useAddress();
  const [problem, setProblem] = useState("");
  const [section, id] = route.split("/");
  return (
    <>
      <header className="top">
        <div className="wrap">
          <a className="brand" href="#/"><img src="/logo.svg" alt="" width="34" height="34" />Gena</a>
          <nav aria-label="Main">
            {LINKS.map(([to, label]) => (
              <a key={to} href={`#/${to}`} aria-current={section === to ? "page" : undefined}>{label}</a>
            ))}
          </nav>
          {CHAIN.name !== "local" && (
            <div className="nets" role="group" aria-label="Network">
              {(Object.keys(CHAINS) as NetName[]).map((n) => (
                <button key={n} aria-pressed={CHAIN.name === n} onClick={() => CHAIN.name !== n && switchTo(n)}>{CHAINS[n].label}</button>
              ))}
            </div>
          )}
          {me ? (
            <span className="me"><span title={me}>{short(me)}</span><button className="button quiet" onClick={disconnect}>Disconnect</button></span>
          ) : (
            <button className="button quiet" onClick={() => connect().then(() => setProblem(""), (e) => setProblem(e.message))}>Connect Adena</button>
          )}
        </div>
        {problem && !me && <p className="wrap problem" role="alert">{problem}</p>}
      </header>
      {section === "positions" ? (id && /^\d+$/.test(id) ? <Position id={id} /> : <Positions />)
        : section === "demo" ? <Demo />
        : section === "agents" ? <Agents />
        : section === "deposit" ? <Deposit />
        : <Landing />}
      <footer className="foot">
        <div className="wrap">
          <p>{CHAIN.faucet ? <>Runs on the {CHAIN_NAME}. The contract has not been audited, so use test tokens only.</> : <>Runs on {CHAIN_NAME} with real GNOT. The contract has not been audited, so only deposit what you can afford to lose.</>}</p>
          <a href={realmUrl}>Contract</a>
          {REPO && <a href={REPO}>Source code</a>}
        </div>
      </footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
