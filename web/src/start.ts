// Opens a GNOT/GNS position for someone who has only GNOT, in one transaction.

import { packageAddress } from "../../lib/chain";
import { poolState } from "../../lib/gena";
import { amounts, priceAt, swapOut } from "../../lib/math";
import { CHAIN, NET } from "./chain";
import type { Call } from "./wallet";

const SWAP = "gno.land/r/gnoswap";
const WRAPPED = "gno.land/r/gnoland/wugnot";
const GNOT = `${WRAPPED}.wugnot`;
const GNS = `${SWAP}/gns.GNS`;
const POOL_FEE = CHAIN.positionFee; // where the position goes
const SWAP_FEE = CHAIN.swapFee; // a deep pool, for buying the GNS
const ROUTER_FEE = 0.0015;
const HALF_WIDTH = 600; // ticks, about 6% each way
const FAR = 9999999999; // deadline

export async function openPosition(owner: string, ugnot: number): Promise<Call[]> {
  const [target, deep, poolAddress, routerAddress] = await Promise.all([
    poolState(NET, `${GNOT}:${GNS}:${POOL_FEE}`),
    poolState(NET, `${GNOT}:${GNS}:${SWAP_FEE}`),
    packageAddress(`${SWAP}/pool`),
    packageAddress(`${SWAP}/router`),
  ]);
  const middle = Math.round(target.tick / target.spacing) * target.spacing;
  const [lower, upper] = [middle - HALF_WIDTH, middle + HALF_WIDTH];
  const [x0, x1] = amounts(1e9, lower, upper, target.tick);
  const asGnot = x1 / priceAt(target.tick);
  const sell = Math.floor((ugnot * asGnot) / (x0 + asGnot));
  const out = swapOut(true, sell, deep.tick, Number(deep.liquidity), SWAP_FEE / 1e6).out * (1 - ROUTER_FEE);
  const keep = ugnot - sell;
  const gns = Math.floor(out * 0.97); // the price may move a little before this lands

  return [
    { pkg: WRAPPED, func: "Deposit", args: [], send: ugnot },
    { pkg: WRAPPED, func: "Approve", args: [routerAddress, sell] },
    {
      pkg: `${SWAP}/router`, func: "ExactInSingleSwapRoute",
      args: [GNOT, GNS, sell, `${GNOT}:${GNS}:${SWAP_FEE}`, gns, 0, FAR, ""],
    },
    { pkg: WRAPPED, func: "Approve", args: [poolAddress, keep] },
    { pkg: `${SWAP}/gns`, func: "Approve", args: [poolAddress, gns] },
    { pkg: `${SWAP}/position`, func: "Mint", args: [GNOT, GNS, POOL_FEE, lower, upper, keep, gns, 0, 0, FAR, owner, ""] },
  ];
}
