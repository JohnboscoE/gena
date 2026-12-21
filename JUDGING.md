# Judging map

Each criterion of the Gnome Tavern Hackathon, what Gena claims for it, and where to check it.

| Criterion | Weight | What we claim | Where to check | Status |
|---|---|---|---|---|
| Technical quality | 40% | A Gno realm takes a GnoSwap position, lets a bonded agent move its range within the owner's limits, and scores each move on-chain against an untouched copy of the position. It pays the winner from the bond. | [`realm/gena`](./realm/gena); `realm/check.sh` (11 tests, including attempts to cheat); three scored cycles on Onyx with [transaction hashes](./README.md#transactions-on-onyx) | Done |
| Technical quality | | The agent reads only the chain, estimates fees from GnoSwap's price records, and asks Qwen to choose. A fixed policy takes over if the model fails. | [`agent/src`](./agent/src); `cd agent && npm test` (15 tests); [public agent log](https://github.com/JohnboscoE/gena/actions/workflows/agent.yml) | Done |
| User appeal | 20% | Open the app, connect Adena, create a GnoSwap position in one click and deposit it. The page shows each move and its score. A switch at the top moves between mainnet and testnet. | [gena-plum.vercel.app](https://gena-plum.vercel.app); [position 40 on Onyx](https://gena-plum.vercel.app/?net=testnet#/positions/40), deposited through the app with Adena | Done |
| Creativity | 20% | The agent is paid only when it beats doing nothing, and it pays the owner from its bond when it doesn't. The contract does the scoring, so nobody has to trust the agent's own report. | [How it works](./README.md#how-it-works); [DESIGN.md](./DESIGN.md) | Done |
| Docs and demo | 20% | A README with the results first, a demo page that needs no wallet, and a local run of the real contracts in three commands | [README](./README.md); [demo page](https://gena-plum.vercel.app/#/demo); [Run it yourself](./README.md#run-it-yourself) | Done |

## Eligibility

| Rule | How we meet it | Evidence |
|---|---|---|
| Deployed on Gno.land mainnet with the testnet deployer's key | Same realm path, same code, same key on both chains | [gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena](https://gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena); deploy tx `1A2D9568D47AC6D70F79527652489427B90D02C28FB1BF3A63E49772BE147804` |
| A real Gno component | The scoring and payout logic is the realm itself | [`realm/gena`](./realm/gena) |
| Public code | This repository | |
| README and demo | README, demo page and the submitted video | [README](./README.md) |

## What is not done

- **No position on mainnet yet.** The contract is live there and the agent checks it every 15 minutes, but nobody has deposited a position, so every scored move so far is on Onyx.
- **The scored trading was staged.** We made the trades around the Onyx moves from accounts we own. They show the contract and agent working, not that the agent beats a real market.
- **Not audited.**
