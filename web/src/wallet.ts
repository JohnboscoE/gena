// Adena, the Gno.land browser wallet. See docs.adena.app.

import { useSyncExternalStore } from "react";
import { reason } from "../../lib/chain";
import { CHAIN_ID, CHAIN_NAME, NET } from "./chain";

interface Reply {
  code: number;
  status: "success" | "failure";
  type: string;
  message: string;
  data: any;
}

interface Adena {
  AddEstablish(name: string): Promise<Reply>;
  GetAccount(): Promise<Reply>;
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<Reply>;
  SwitchNetwork(chainId: string): Promise<Reply>;
  DoContract(tx: { messages: { type: string; value: object }[]; memo?: string }): Promise<Reply>;
  On(event: "changedAccount", f: (address: string) => void): void;
}

export interface Call {
  pkg: string;
  func: string;
  args: (string | number | boolean)[];
  send?: number; // ugnot
}

let address = "";
const listeners = new Set<() => void>();
function setAddress(a: string) {
  address = a;
  listeners.forEach((f) => f());
}
export const useAddress = () =>
  useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => address);

function adena(): Adena {
  const a = (window as { adena?: Adena }).adena;
  if (!a) throw new Error("Adena wallet was not found. Install it from adena.app, then reload this page.");
  return a;
}

function must(r: Reply): Reply {
  if (r.status === "success") return r;
  if (r.type === "TRANSACTION_REJECTED" || r.type === "CONNECTION_REJECTED") throw new Error("You declined the request in Adena.");
  const detail = r.data?.error ?? r.data?.log;
  throw new Error(detail ? reason(typeof detail === "string" ? detail : JSON.stringify(detail), r.data?.log ?? "") : r.message);
}

let watching = false;

export async function connect(): Promise<string> {
  const a = adena();
  const joined = await a.AddEstablish("Gena");
  if (joined.type !== "ALREADY_CONNECTED") must(joined);
  let account = must(await a.GetAccount()).data;
  if (account.chainId !== CHAIN_ID) {
    const switched = await a.SwitchNetwork(CHAIN_ID);
    if (switched.status !== "success") {
      must(await a.AddNetwork({ chainId: CHAIN_ID, chainName: CHAIN_NAME, rpcUrl: NET.rpc }));
      await a.SwitchNetwork(CHAIN_ID); // some versions switch by themselves after adding
    }
    account = must(await a.GetAccount()).data;
    if (account.chainId !== CHAIN_ID) throw new Error(`Switch Adena to ${CHAIN_NAME} (${CHAIN_ID}) and connect again.`);
  }
  if (!watching) {
    watching = true;
    a.On("changedAccount", (next) => address && setAddress(next)); // not after disconnecting
  }
  setAddress(account.address);
  return account.address;
}

/** Forgets the account here. Adena keeps the site on its own list until the user removes it there. */
export const disconnect = () => setAddress("");

/** Sends the calls as one transaction and returns its hash. */
export async function send(...calls: Call[]): Promise<string> {
  const caller = address || (await connect());
  const reply = must(
    await adena().DoContract({
      messages: calls.map((c) => ({
        type: "/vm.m_call",
        value: { caller, send: c.send ? `${c.send}ugnot` : "", pkg_path: c.pkg, func: c.func, args: c.args.map(String) },
      })),
    }),
  );
  return reply.data.hash;
}
