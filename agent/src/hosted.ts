// One round of the agent, for a timer such as the GitHub workflow in
// .github/workflows/agent.yml. The account comes from MNEMONIC.

import { NET } from "./config.js";
import { round } from "./round.js";
import { Wallet } from "./wallet.js";

const START_WITHIN = 240_000; // ms. No position is started after this.

const started = Date.now();
const deadline = started + START_WITHIN;
// The testnet's node drops requests now and then, and the next round is a while away.
for (let left = 4; left > 0; left--) {
  try {
    if (await round(await Wallet.open(NET.rpc), deadline)) break;
  } catch (e) {
    console.log("could not read the chain:", (e as Error).message);
  }
  if (Date.now() > deadline) break;
  await new Promise((r) => setTimeout(r, 5000));
}
console.log(`round done in ${Math.round((Date.now() - started) / 1000)} s`);
