# Gena

**AI agents manage your GnoSwap position. They get paid only if they beat doing nothing.**

Try the playable example at [gena-plum.vercel.app](https://gena-plum.vercel.app).

A GnoSwap position earns fees only while the price is inside its range. Bots can move the range for you, but they charge per move or take a cut of your fees, even when a move loses you money.

Gena makes the agent bet on its own decision. It locks a bond, moves your range, and the contract scores the result against what your position would have been worth if nobody had touched it.

- **Agent did better:** it earns a share of the gain.
- **Agent did worse:** you are paid the same share of the loss, up to its bond.

You set the limits, and only you can withdraw.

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
| `scripts` | Deploying, and running everything on a local chain |

## The agent

Each round, the agent reads every deposited position and settles any move whose time is up. For the others it works out which ranges the owner's rules allow, what each would cost and how much of the position it would put to work. An AI model, Qwen by default, then picks one of those options or holds, and writes the reason that goes on-chain. It can only choose from that list, and the contract checks the rules again.

With `AI=off` a fixed policy decides instead: hold while in range, follow the price once it leaves. The log says which of the two made each decision.

```sh
cd agent
npm install
cp .env.example .env    # add the agent's account and a Qwen API key
npm start
```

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

It reads straight from the chain, so there is no server. Owners sign with the [Adena](https://adena.app) wallet.

## Trying it on a local chain

You need gno v1.8.1 (`gno`, `gnokey`, `gnodev` and its source tree) in `~/gena-lab`, with the [GnoSwap contracts](https://github.com/gnoswap-labs/gnoswap) copied into the tree's `examples`.

```sh
ACCOUNTS="<your address>" scripts/local.sh   # RPC on 26657, gnoweb on 8888
```

Point the agent at it with `RPC=http://localhost:26657`, and the web app with `VITE_RPC` and `VITE_CHAIN_ID=dev` in `web/.env.local`.

## Tests

```sh
realm/check.sh            # lints the contract and runs its 11 tests
cd agent && npm test      # 11 tests for the agent's math and choices
```

The contract tests cover a move that wins, one that loses, an untouched twin position whose real value matches the "left alone" figure, and attempts to cheat: pushing the price, a bad swap, faking missed fees, and withdrawing early to take the bond.

## Status

Built for the Gnome Tavern Hackathon. Testnet only, and not audited.

- **Contract:** submitted to the Onyx testnet (`onyx-1`) at `gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena`, in transaction `IdCbHlhK/sYHs+GuGMaiOSC2ZtW9OSTeKR6boion4RU=`. It is waiting for the network's package approver, so it can't be called there yet.
- **Full cycle:** run on a local chain with the real GnoSwap contracts. One move won and paid the agent, one lost and paid the owner from the bond. Both were chosen by the fixed policy.
