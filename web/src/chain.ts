import { useCallback, useEffect, useRef, useState } from "react";
import { chainTime, evaluate, packageAddress, type Network, type Value } from "../../lib/chain";

const env = import.meta.env;

export type NetName = "mainnet" | "testnet";

export interface Chain {
  name: NetName | "local";
  label: string; // for the switch
  chainName: string; // in sentences
  chainId: string;
  rpc: string;
  gnoweb: string;
  gnoswap: string;
  faucet?: string; // only where tokens are free
  positionFee: number; // pool a new position goes into
  swapFee: number; // deeper pool used to buy the other token
  agentRuns: boolean; // whether our hosted agent watches this chain
}

const REALM = "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena"; // the same path on both chains

export const CHAINS: Record<NetName, Chain> = {
  mainnet: {
    name: "mainnet", label: "Mainnet", chainName: "Gno.land mainnet", chainId: "gnoland-1",
    rpc: "https://rpc.gno.land:443", gnoweb: "https://gno.land", gnoswap: "https://gnoswap.io",
    positionFee: 3000, swapFee: 3000, agentRuns: false,
  },
  testnet: {
    name: "testnet", label: "Testnet", chainName: "Onyx testnet", chainId: "onyx-1",
    rpc: "https://rpc.onyx.testnets.gno.land:443", gnoweb: "https://onyx.testnets.gno.land", gnoswap: "https://onyx.gnoswap.io",
    faucet: "https://faucet.gno.land", positionFee: 10000, swapFee: 3000, agentRuns: true,
  },
};

/** Mainnet unless the visitor chose the testnet, by the switch or with ?net=testnet in a link. */
function pick(): Chain {
  if (env.VITE_RPC) {
    // a local chain, see scripts/local.sh
    return {
      ...CHAINS.testnet, name: "local", label: "Local", chainName: env.VITE_CHAIN_NAME ?? "local chain",
      chainId: env.VITE_CHAIN_ID ?? "dev", rpc: env.VITE_RPC, gnoweb: env.VITE_GNOWEB ?? "http://localhost:8888", faucet: undefined,
    };
  }
  const asked = new URLSearchParams(location.search).get("net");
  if (asked === "mainnet" || asked === "testnet") localStorage.setItem("gena-net", asked);
  return CHAINS[localStorage.getItem("gena-net") === "testnet" ? "testnet" : "mainnet"];
}

export const CHAIN = pick();

export function switchTo(name: NetName) {
  localStorage.setItem("gena-net", name);
  history.replaceState(null, "", location.pathname + location.hash); // drops ?net=, so the stored choice wins
  location.reload();
}

export const NET: Network = { rpc: CHAIN.rpc, realm: env.VITE_REALM ?? REALM };
export const CHAIN_ID = CHAIN.chainId;
export const CHAIN_NAME = CHAIN.chainName;
export const GNOWEB = CHAIN.gnoweb;
export const REPO: string = env.VITE_REPO ?? "https://github.com/JohnboscoE/gena";
export const AGENT_LOG: string = env.VITE_AGENT_LOG ?? "https://github.com/JohnboscoE/gena/actions/workflows/agent.yml";
export const realmUrl = GNOWEB + NET.realm.replace("gno.land", "");

export interface Loaded<T> {
  data?: T;
  error?: string;
  reload: () => void;
}

export const WAITING = `The contract has been submitted to the ${CHAIN_NAME}, but the network has not switched it on yet. This page will work as soon as it does.`;

/** Until a submitted package is approved, the node answers as if it did not exist. */
const explain = (e: Error) => (/InvalidPkgPath/.test(e.message) ? WAITING : e.message);

/** Loads chain data and keeps it fresh. A failed refresh keeps showing what was there. */
export function useChain<T>(load: () => Promise<T>, key: string, every = 15_000): Loaded<T> {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key });
  const latest = useRef(load);
  latest.current = load;
  const run = useCallback(() => {
    latest.current().then(
      (data) => setState({ key, data }),
      (e) => setState((s) => ({ key, data: s.key === key ? s.data : undefined, error: explain(e as Error) })),
    );
  }, [key]);
  useEffect(() => {
    run();
    const id = setInterval(run, every);
    return () => clearInterval(id);
  }, [run, every]);
  return state.key === key ? { ...state, reload: run } : { reload: run };
}

/** The chain's clock, which can differ from this computer's. Ticks every second. */
export function useNow(): number | undefined {
  const [offset, setOffset] = useState<number>();
  const [, force] = useState(0);
  useEffect(() => {
    chainTime(NET.rpc).then((t) => setOffset(t - Date.now() / 1000), () => {});
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return offset === undefined ? undefined : Date.now() / 1000 + offset;
}

const GNFT = "gno.land/r/gnoswap/gnft";

/** GnoSwap positions an address holds. There is no index on-chain, so every id is checked, in one request. */
export async function positionsOf(owner: string): Promise<string[]> {
  if (!/^g1[a-z0-9]{38}$/.test(owner)) throw new Error("not a Gno address");
  const [supply] = await evaluate(NET.rpc, GNFT, "TotalSupply()");
  const checks = Array.from({ length: Number(supply) + 60 }, (_, i) => // burned ids leave gaps
    `if a, e := OwnerOf("${i + 1}"); e == nil && a == "${owner}" { out = append(out, "${i + 1}") }; `);
  const [mine] = await evaluate(NET.rpc, GNFT, `func() []string { out := []string{}; ${checks.join("")}return out }()`);
  return ((mine as Value[]) ?? []).map(String);
}

export const realmAddress = packageAddress(NET.realm);
