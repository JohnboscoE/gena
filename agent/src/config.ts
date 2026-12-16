import { packageAddress, type Network } from "../../lib/chain.js";

export interface AgentNet extends Network {
  realmAddress: string;
  label: string; // shown in the log, empty for a single chain
}

const REALM = "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena"; // the same path on both chains

/** The chains our hosted agent knows by name. */
export const RPCS: Record<string, string> = {
  testnet: "https://rpc.onyx.testnets.gno.land:443",
  mainnet: "https://rpc.gno.land:443",
};

export async function network(rpc: string, realm = REALM, label = ""): Promise<AgentNet> {
  return { rpc, realm, realmAddress: await packageAddress(realm), label };
}

export const NET = await network(process.env.RPC ?? RPCS.testnet, process.env.REALM ?? REALM);

export const POOL_ADDRESS = await packageAddress("gno.land/r/gnoswap/pool");
export const ROUTER_ADDRESS = await packageAddress("gno.land/r/gnoswap/router");

/** "gno.land/r/gnoswap/gns.GNS" is the token GNS in package gno.land/r/gnoswap/gns. */
export const tokenPackage = (token: string) => token.slice(0, token.lastIndexOf("."));
