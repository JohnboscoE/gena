// One round of the agent, for a timer. Vercel runs it through api/agent.ts and
// GitHub through .github/workflows/agent.yml. The account comes from MNEMONIC.

import { pathToFileURL } from "node:url";
import { NET } from "./config.js";
import { round } from "./round.js";
import { Wallet } from "./wallet.js";

/** No position is started after `startWithin` milliseconds. */
export async function oneRound(startWithin: number): Promise<void> {
  const started = Date.now();
  const deadline = started + startWithin;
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
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await oneRound(240_000);
