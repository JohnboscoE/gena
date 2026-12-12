# Gena: design

**One line:** AI agents manage your GnoSwap position, and get paid only if they beat doing nothing.

## Why this and not plain auto-rebalancing

`rangekeeper` and `keel` already auto-rebalance GnoSwap positions on Onyx. Rangekeeper pays a tip per move and keel takes a share of fees. Neither checks whether a move helped. Gena does, on-chain, and the agent's own money is at stake.

## How it works

1. **Deposit.** An owner deposits a position NFT and sets rules.
2. **Move.** A bonded agent calls `Rebalance` with a new range, a swap and a short reason. The realm checks the rules, locks the agent's bond, and leaves a dust "shadow" position in the old range.
3. **Wait.** One move at a time per position, for a fixed scoring period set by the owner.
4. **Settle.** Anyone calls `Settle`. The realm compares:
   - **Managed:** the tokens and fees the position has now.
   - **Left alone:** what the old position would hold now, plus the fees it would have earned.
5. **Pay.** If managed is higher, the agent gets a share of the gain. If it is lower, the owner gets paid from the bond. Both use the same percentage.

The agent's results are stored on-chain, giving each agent a public track record.

## Scoring

Both sides are valued in one token at the same average price from GnoSwap's oracle.

- Left-alone tokens: `GetAmountsForLiquidity(price, oldLower, oldUpper, oldLiquidity)`
- Left-alone fees: `(growth inside old range now - at the move) * oldLiquidity / 2^128`, less GnoSwap's withdrawal fee
- Managed: the same formula on the new range, plus tokens that did not fit

Swap costs and withdrawal fees count against the agent automatically, because they reduce the managed side.

**Tested:** `spikes/shadowtest` compares the fee formula with a real untouched position, including a trip out of range and back. The result matches to the unit. It also shows the old range's data is erased if no shadow is left there.

**Dilution:** taking the old liquidity out of its range makes every unit left there earn more. Crediting the old position at that higher rate would let a tiny trade in an empty range fake large missed fees. So the rate is scaled back to what it would have been with the old liquidity there and the new one absent: `rate * active / (active - new + old)`. The part of the two ranges that overlaps is worked out separately from the rest.

## Rules the realm enforces

| Rule | Purpose |
|---|---|
| Only bonded agents can move; owner can name a single allowed agent | Accountability |
| Minimum and maximum width; range centre within a set distance of the price | Limits bad decisions |
| Minimum swap output priced from the oracle average, at most 2% below it | Stops sandwiching and bad swaps |
| Spot must be near the oracle average | Stops moves at a pushed price |
| Minimum bond, as a share of position value | Losses have to hurt |
| Pool must keep at least 30 price observations | Settlement needs price history that a losing agent cannot trade away cheaply |
| One unsettled move per position | Clean scoring |
| Only the owner can withdraw, at any time | Agents can never take funds |

Withdrawing during a scoring period settles the move first. An agent who is ahead is paid. One who is behind loses nothing, because every move starts behind by its swap costs and an owner could otherwise withdraw at once to take the bond.

If settling ever becomes impossible, for example during a GnoSwap halt, `ForceWithdraw` opens three days after the period ends and returns the position without a score.

## Ways to cheat, and the answer

| Attack | Answer |
|---|---|
| Push the price at settlement | Settlement uses an oracle average, not spot |
| Choose a lucky moment to settle | Price window is fixed to the end of the scoring period, not to when `Settle` is called |
| Wash-trade to inflate fees | The agent pays the full fee and gets back only a share of it |
| Take wild bets with a small bond | Minimum bond plus shift and width limits |
| Never settle a losing move | Anyone can settle |
| Owner withdraws to dodge paying | Withdrawal settles first |
| Owner withdraws at once to take the bond | Early withdrawal never costs the agent |

Short scoring periods include market luck. Equal percentages up and down mean luck averages out, so an agent without skill loses its costs over time.

## Known limits

- An agent's own swap moves the price. In a thin pool that can flatter or hurt its score. The 2% cap on swap loss bounds the effect.
- Nothing stops someone from being both owner and agent to build a flattering record. A record is only worth as much as the positions behind it.
- If the pool no longer remembers the end of the scoring period, settlement uses the latest five minutes instead.
- A position can be too small for a move to pay. `Rebalance` uses about 280 million gas, which is about 0.3 GNOT at the testnet's gas price.

## Scope

**In:** realm, unit tests against the real GnoSwap contracts, one AI agent, web app, on-chain `Render` page. Any GnoSwap pool of registered tokens.

**Out:** restaking for GNS rewards, shared vaults, mainnet.

The AI chooses whether to move and which range to take. Ranges and swap amounts come from ordinary math, so it can only pick among moves the rules allow.
