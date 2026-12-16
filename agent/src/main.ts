// Runs the agent on this computer, round after round.

import { NET } from "./config.js";
import { round } from "./round.js";
import { Wallet } from "./wallet.js";

const EVERY = Number(process.env.EVERY_SECONDS ?? 30) * 1000;

const wallet = await Wallet.open(NET.rpc);
console.log(`agent ${wallet.address}\nrealm ${NET.realm}`);
for (;;) {
  try {
    await round(NET, wallet);
  } catch (e) {
    console.log("could not read the chain:", (e as Error).message);
  }
  if (process.argv.includes("--once")) break;
  await new Promise((r) => setTimeout(r, EVERY));
}
