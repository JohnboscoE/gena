import { packageAddress, type Network } from "../../lib/chain.js";

const realm = process.env.REALM ?? "gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena";

export const NET: Network & { realmAddress: string } = {
  rpc: process.env.RPC ?? "https://rpc.onyx.testnets.gno.land:443",
  realm,
  realmAddress: await packageAddress(realm),
};

export const POOL_ADDRESS = await packageAddress("gno.land/r/gnoswap/pool");
export const ROUTER_ADDRESS = await packageAddress("gno.land/r/gnoswap/router");

/** "gno.land/r/gnoswap/gns.GNS" is the token GNS in package gno.land/r/gnoswap/gns. */
export const tokenPackage = (token: string) => token.slice(0, token.lastIndexOf("."));
