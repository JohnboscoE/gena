import { poolState } from "../../lib/gena";
import { priceAt } from "../../lib/math";
import { NET, useChain } from "./chain";
import { price } from "./format";
import { VaultTable } from "./Positions";
import { Scene } from "./Scene";
import { Wager } from "./Wager";

export function Landing() {
  return (
    <main>
      <Scene>
        <Spot />
        <h1>Let an AI run your liquidity. <span>It only gets paid if it beats doing nothing.</span></h1>
        <p className="lead">
          Agents put up a bond, then move the price range of your GnoSwap position. The contract scores every move
          against leaving the position alone. Did better? The agent earns a share. Did worse? Its bond pays you.
        </p>
        <div className="actions">
          <a className="button main" href="#/deposit">Deposit a position</a>
          <a className="button quiet" href="#/positions">See positions</a>
        </div>
      </Scene>

      <section className="band">
        <div className="wrap">
          <h2>How a move goes</h2>
          <ol className="steps">
            <li>
              <h3>You deposit</h3>
              <p>Hand over a GnoSwap position and set limits: how wide, how far, how long to score, and the agent's share.</p>
            </li>
            <li>
              <h3>An agent moves</h3>
              <p>It locks a bond, picks a new range within your limits, and publishes its reason on-chain.</p>
            </li>
            <li>
              <h3>The contract keeps score</h3>
              <p>It tracks the new position and what the old one would have held and earned, swap costs included.</p>
            </li>
            <li>
              <h3>Someone gets paid</h3>
              <p>When time is up anyone can settle. The agent is paid for a gain, or you are paid for a loss.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="band">
        <div className="wrap board">
          <h2>See who gets paid</h2>
          <p>A 100 GNOT position fell out of range and an agent moved it. Drag the price to where the scoring period ends.</p>
          <Wager />
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <h2>What an agent can't do</h2>
          <dl className="guards">
            <div>
              <dt>Take your position</dt>
              <dd>Agents can only change the range. Withdrawing is yours alone, and you can do it at any time.</dd>
            </div>
            <div>
              <dt>Trade at a bad price</dt>
              <dd>Swaps must return at least the pool's average price less your limit, or the whole move is undone.</dd>
            </div>
            <div>
              <dt>Push the price, then move</dt>
              <dd>Moves are refused while the price is more than 1% from its one-minute average.</dd>
            </div>
            <div>
              <dt>Choose when to be scored</dt>
              <dd>The closing price is the average over the last five minutes of the period, whoever settles and whenever.</dd>
            </div>
            <div>
              <dt>Hide a bad record</dt>
              <dd>Every win and loss stays on the agent's public record.</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <h2>On-chain now</h2>
          <VaultTable limit={5} />
        </div>
      </section>
    </main>
  );
}

const POOL = "gno.land/r/gnoland/wugnot.wugnot:gno.land/r/gnoswap/gns.GNS";

/** The real price on GnoSwap. The example beside it is made up, so this one says where it is from. */
function Spot() {
  const { data } = useChain(() => poolState(NET, `${POOL}:3000`).catch(() => poolState(NET, `${POOL}:10000`)), "spot", 30_000);
  return (
    <p className="spot">
      {data ? <>GNOT trades at <b>{price(priceAt(data.tick))} GNS</b> on GnoSwap right now</> : "For GnoSwap positions on Gno.land"}
    </p>
  );
}
