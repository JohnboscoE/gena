import { useCallback, useEffect, useRef, useState } from "react";
import { chainTime, evaluate, packageAddress, type Network } from "../../lib/chain";

const env = import.meta.env;

export const NET: Network = {
  rpc: env.VITE_RPC ?? "https://rpc.onyx.testnets.gno.land:443",
  realm: env.VITE_REALM ?? "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena",
};
export const CHAIN_ID: string = env.VITE_CHAIN_ID ?? "onyx-1";
export const CHAIN_NAME: string = env.VITE_CHAIN_NAME ?? "Onyx testnet";
export const GNOWEB: string = env.VITE_GNOWEB ?? "https://onyx.testnets.gno.land";
export const REPO: string = env.VITE_REPO ?? "https://github.com/JohnboscoE/gena";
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

/** GnoSwap positions an address holds. There is no index on-chain, so each one is looked up. */
export async function positionsOf(owner: string): Promise<string[]> {
  const [supply] = await evaluate(NET.rpc, GNFT, "TotalSupply()");
  const ids = Array.from({ length: Number(supply) + 60 }, (_, i) => String(i + 1)); // burned ids leave gaps
  const mine: string[] = [];
  for (let i = 0; i < ids.length; i += 12) {
    const owners = await Promise.all(
      ids.slice(i, i + 12).map((id) => evaluate(NET.rpc, GNFT, `MustOwnerOf("${id}")`).then((r) => r[0], () => null)),
    );
    owners.forEach((o, j) => o === owner && mine.push(ids[i + j]));
  }
  return mine;
}

export const realmAddress = packageAddress(NET.realm);
