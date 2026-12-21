<img src="web/public/logo.svg" alt="" width="88" />

# Gena

**AI agents manage your GnoSwap position. They get paid only if they beat doing nothing.**

- **Live on Gno.land mainnet:** [`gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena`](https://gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena), and [in the app](https://gena-plum.vercel.app/#/positions)
- **Scored moves on the Onyx testnet:** [on gnoweb](https://onyx.testnets.gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena) or [in the app](https://gena-plum.vercel.app/?net=testnet#/positions). The switch at the top of the app moves between the two.
- **Try it in your browser, no wallet needed:** [gena-plum.vercel.app/#/demo](https://gena-plum.vercel.app/#/demo)
- **Run the real contract on your own machine:** [three commands](#run-it-yourself)

> Gnome Tavern Hackathon. Judged on technical quality 40%, user appeal 20%, creativity 20%, docs and demo 20%. [JUDGING.md](./JUDGING.md) maps each one to something you can check.

### Results so far

| What | Result | Check it |
|---|---|---|
| Scored moves on Onyx | 3: two won (+0.48%, +1.26% against leaving the position alone), one lost (-0.47%, the owner was paid from the agent's bond) | [Transactions](#transactions-on-onyx) |
| Moves declined | 48 "hold" decisions in the public log of the hourly backup, 15 to 21 Dec, each with Qwen's reason | [Agent log](https://github.com/JohnboscoE/gena/actions/workflows/agent.yml) |
| Fee estimate | within 0.3% of the fees the pool recorded | [The agent](#the-agent) |
| Hosted agent | every 15 minutes on Vercel; the last 100 runs, 20 Dec 19:56 to 21 Dec 20:41 UTC, all succeeded | |
| Mainnet | contract live, same code and path as Onyx; no position deposited yet | [Transactions on mainnet](#transactions-on-mainnet) |
| Tests | 11 contract tests, 15 agent tests | [Tests](#tests) |

The trades around the scored moves were made by us, so the wins show the contract and agent working, not that the agent beats a real market.

## The problem

A GnoSwap position earns fees only while the price is inside its range. When the price moves out, it earns nothing until the price comes back or someone moves the range. Both ways of handling that are poor:

- **Doing it yourself** means watching the price all day. Every move costs swap fees, and a badly timed one leaves you worse off than doing nothing.
- **Using a bot** usually means paying per move or giving up a cut of your fees, even when its moves lose you money. It is also hard to tell whether it helped, because nobody shows you what would have happened without it.

The people managing the position get paid for acting, not for being right.

## The solution

Gena makes the agent bet on its own decision. It locks a bond, moves your range, and the contract scores the result against what your position would have been worth if nobody had touched it.

- **Agent did better:** it earns a share of the gain.
- **Agent did worse:** its bond pays you the same share of the loss, up to the size of the bond.

You set the limits, and only you can withdraw. Gena does not insure you against losses: with the default settings the agent covers 20% of what a bad move cost. The point is that it loses its own money when it is wrong.

## Run it yourself

This runs the real Gena and GnoSwap contracts on a local chain and plays one full cycle: deposit, price move, agent decision, scoring, payout. No wallet, tokens or API key needed.

You need Node 22 or newer, 4 GB of free memory, and Linux, macOS or Windows with WSL. On Windows, run the two scripts inside WSL; the rest works in either.

```sh
git clone https://github.com/JohnboscoE/gena && cd gena
scripts/setup.sh        # once: downloads gno and GnoSwap into ~/gena-lab, about 160 MB
scripts/local.sh        # starts the chain, leave it running
```

Then in a second terminal:

```sh
cd agent
npm install
npm run local           # plays the cycle, about 15 minutes because each move is scored for 10
```

It prints each step and ends with both values and who got paid. The trades and prices are scripted, and the accounts use published test phrases, so never send them real tokens.

To watch it in the web app, put this in `web/.env.local`, then run `npm install` and `npm run dev` in `web`:

```sh
VITE_RPC=http://localhost:26657
VITE_CHAIN_ID=dev
VITE_GNOWEB=http://localhost:8888
```

The contract's own page is at `http://localhost:8888/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena`. The agent uses a fixed policy here unless `agent/.env` has an `AI_KEY`.

## How it works

1. **Deposit.** The owner hands over a GnoSwap position and sets rules: range width, distance from the price, swap slippage, scoring period, the agent's share and the bond size.
2. **Move.** A bonded agent calls `Rebalance` with a new range, a swap and a one-line reason. The contract checks the rules, locks the bond and moves the liquidity. It leaves about 1/1000 of it in the old range, which keeps GnoSwap's fee data for that range alive.
3. **Score.** At the end of the period, both versions are valued at the same average price. "Left alone" is the old liquidity in the old range, plus the fees it would have earned. Swap costs count against the agent.
4. **Settle.** Anyone can call `Settle`. The contract pays the agent or the owner, and adds the result to the agent's public record.

[DESIGN.md](DESIGN.md) covers the scoring math, the ways to cheat and what stops them, and the known limits.

## What is in this repo

| Folder | What it is |
|---|---|
| `realm/gena` | The contract, in Gno |
| `realm/tests` | Its tests, which run against the real GnoSwap contracts |
| `agent` | The AI agent, in TypeScript |
| `web` | The web app, in React |
| `lib` | Chain reads and liquidity math shared by the agent and the web app |
| `scripts` | Setting up and running a local chain, and deploying |

## The agent

Each round, the agent reads every deposited position and settles any move whose time is up. For the others it works out which ranges the owner's rules allow, what each would cost and how much of the position it would put to work. An AI model, Qwen by default, then picks one of those options or holds, and writes the reason that goes on-chain. It can only choose from that list, and the contract checks the rules again.

For each option it also estimates the fees to expect over the scoring period, at the trading pace of the last period, hour and day. GnoSwap records the price after every block with trades, and the distance the price travelled gives the fees per unit of liquidity. So the estimate needs nothing but the chain, even for an agent that has just started. In a check on Onyx it came within 0.3% of the fees the pool recorded.

With `AI=off`, or when the model cannot be reached, a fixed policy decides instead: hold while in range, follow the price once it leaves. The log says which of the two made each decision.

```sh
cd agent
npm install
cp .env.example .env    # add the agent's account and a Qwen API key
npm start
```

Ours runs every 15 minutes on Vercel, from a schedule in [`vercel.json`](vercel.json) that starts [`agent/src/vercel.ts`](agent/src/vercel.ts). It has no public address, and its key and account are private settings there. A backup runs every hour on GitHub Actions, from [`.github/workflows/agent.yml`](.github/workflows/agent.yml), and [its log](https://github.com/JohnboscoE/gena/actions/workflows/agent.yml) is public, including the reason for each hold.

Anyone can run an agent. It needs some GNOT for gas and wrapped GNOT for the bond:

```sh
npm run tool                          # lists the commands
npm run tool -- wrap 10000000         # wraps 10 GNOT
npm run tool -- name "My agent"
```

## The web app

```sh
cd web
npm install
npm run dev
```

It reads straight from the chain, so there is no server. It opens on mainnet, and the switch at the top moves to the testnet. Owners sign with the [Adena](https://adena.app) wallet. To try it on Onyx, get test GNOT from the [faucet](https://faucet.gno.land), connect on the [Deposit page](https://gena-plum.vercel.app/?net=testnet#/deposit), and create a small test position there with one click. Our agent looks at every position about every 15 minutes. It moves one only when it expects to come out ahead, so in a quiet pool it will mostly hold.

## Tests

```sh
scripts/setup.sh          # once, if you have not run it yet
realm/check.sh            # lints the contract and runs its 11 tests
cd agent && npm test      # 15 tests for the agent's math and choices
```

The contract tests cover a move that wins, one that loses, an untouched twin position whose real value matches the "left alone" figure, and attempts to cheat: pushing the price, a bad swap, faking missed fees, and withdrawing early to take the bond.

## Status

Built for the Gnome Tavern Hackathon. Not audited.

- **Contract:** the same code at the same path on Gno.land mainnet (`gnoland-1`), [on gnoweb](https://gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena), and on the Onyx testnet (`onyx-1`), [on gnoweb](https://onyx.testnets.gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena). Both were deployed by the same key. On mainnet the agent watches it every 15 minutes, but no position has been deposited there yet.
- **Two full cycles on Onyx:** run on 14 December 2026 with [position 34](https://gena-plum.vercel.app/?net=testnet#/positions/34), a real GnoSwap position. Qwen made every decision.
  - **Cycle 1, lost.** The price left its range and the agent moved it, 0.47% worse than doing nothing. The contract paid the owner 0.002898 GNOT from the bond. The agent had no way to see that the pool was too quiet to repay the move, so we gave it the fee estimate described above.
  - **Held twice.** With the estimate it declined to move, once in the quiet pool and once after a short burst of trades. We then added the last-hour pace to the estimate.
  - **Cycle 2, won.** With steadier trading it narrowed the range and finished 0.48% ahead. The contract paid it 0.002988 GNOT.
  - **Cycle 3, won, with the agent running on its own.** On 16 December the hosted agent moved [position 40](https://gena-plum.vercel.app/?net=testnet#/positions/40), deposited from an Adena wallet through the web app, to a narrower range. It finished 1.26% ahead of doing nothing, and the contract paid the agent 0.005182 GNOT.
  - **What was staged.** We own both accounts and made the trades, before and after the moves. The win depended on that trading carrying on. This shows the contract and the agent working, not that the agent makes money in a real market.
- **Full cycle on a local chain:** run with the real GnoSwap contracts. Moves chosen by Qwen and by the fixed policy have won and paid the agent, and a fixed-policy move lost and paid the owner from the bond.
- **Demo page:** the prices and fees are made up and nothing touches a chain. The agent's fixed policy is the same code the real agent runs.
- **Wallet:** the web app was tested with a stand-in that signs real transactions, on a local chain and on Onyx. Position 40 was created and deposited on Onyx with the Adena extension through the app.

### Transactions on Onyx

| Cycle | Step | Transaction |
|---|---|---|
| | Open a GnoSwap position | `F845B0A405D8BEAE57FFB23C25A968C1C8739D0086B983CEAB2F72768A2FE7F6` |
| | Deposit it into Gena | `FA094914F8BF4803D7740A7DAAA03D80514A5C7CA1A1CB3B26D496508F77540F` |
| 1 | Agent posts its bond | `A69DE7F4285C0BAF792560D3FD4F540C6DE0040BB0C3953EDBD4C0C4E63D1235` |
| 1 | Agent moves the range | `28D24B63CCC079C6EFA200E24CC9D5B4689408A68EB2725C600C56A519FBF16F` |
| 1 | Settle, the owner is paid | `85DCCE51D131E1A294432A5774788295713A69C313D444D2AA2D062E49119C2A` |
| 2 | Agent moves the range | `8294B1EEB3C4CE7B64ECB2BC7E7197B0FC2D5316698847DA44CB10A3E241D15C` |
| 2 | Settle, the agent is paid | `282B7AF446BC11E4D7FBFA8C1F7389199B65FF2CAC4EC717927729CCDCAE4D00` |
| 3 | Hosted agent moves position 40 | `BD31CA76A07F9F727A3F3501C0B23DA99EE031D096A07D2A749B9D5A80CECD0F` |

### Transactions on mainnet

| Step | Transaction |
|---|---|
| Deploy the contract, same key as Onyx (block 2323870) | `1A2D9568D47AC6D70F79527652489427B90D02C28FB1BF3A63E49772BE147804` |
| Make the GNOT/GNS 0.3% pool keep the 30 price records Gena needs to score moves (block 2324743) | `C9D1EFD45A9AAAF7D5390AF891B01CF2EA7E543D8757FE9E038829D50F616D3B` |
