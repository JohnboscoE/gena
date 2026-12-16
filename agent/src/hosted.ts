// One round of the agent, for a timer. Vercel runs it through api/agent.ts and
// GitHub through .github/workflows/agent.yml. The account comes from MNEMONIC.

import { pathToFileURL } from "node:url";
import { RPCS, network } from "./config.js";
import { round } from "./round.js";
import { Wallet } from "./wallet.js";

/**
 * Looks at every chain named in NETWORKS (default "testnet", or for example
 * "mainnet,testnet"). No position is started after `startWithin` milliseconds.
 */
export async function oneRound(startWithin: number): Promise<void> {
  const started = Date.now();
  const deadline = started + startWithin;
  const names = (process.env.NETWORKS || "testnet").split(",").map((n) => n.trim()).filter((n) => RPCS[n]);
  for (const name of names) {
    const net = await network(RPCS[name], undefined, names.length > 1 ? name : "");
    // Nodes drop requests now and then, and the next round is a while away.
    for (let left = 4; left > 0; left--) {
      try {
        if (await round(net, await Wallet.open(net.rpc), deadline)) break;
      } catch (e) {
        const message = (e as Error).message;
        if (/InvalidPkgPath/.test(message)) {
          console.log(`the contract is not live on ${name} yet`);
          break;
        }
        console.log(`could not read ${name}:`, message);
      }
      if (Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  console.log(`round done in ${Math.round((Date.now() - started) / 1000)} s`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await oneRound(240_000);
