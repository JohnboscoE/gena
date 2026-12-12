import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { priceAt } from "../../lib/math";
import { holds, payout } from "./example";
import { price } from "./format";
import { NEW, OLD, SCORING, STEP, move, settled, start, step, type Sim } from "./sim";

const PER_TICK = 0.112; // px
const PER_SAMPLE = 3.2; // px
const MIDDLE = 13280; // the tick drawn at the middle of the phone's chart

const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the phone's chart sits in the hero, so both can draw the same picture. */
interface Frame {
  width: number;
  height: number;
  left: number;
  top: number;
  w: number;
  h: number;
}

/** Landing page scene. The phone shows the same price and ranges as the page behind it. */
export function Scene({ children }: { children: ReactNode }) {
  const [still] = useState(prefersStill);
  const [sim, setSim] = useState<Sim>(() => (still ? settled(0) : start()));
  const [paused, setPaused] = useState(false);
  const pressing = useRef(false);
  const hero = useRef<HTMLElement>(null);
  const chart = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame>();

  useLayoutEffect(() => {
    const measure = () => {
      if (!hero.current || !chart.current) return;
      const a = hero.current.getBoundingClientRect();
      const b = chart.current.getBoundingClientRect();
      setFrame({ width: a.width, height: a.height, left: b.left - a.left, top: b.top - a.top, w: b.width, h: b.height });
    };
    const watch = new ResizeObserver(measure);
    watch.observe(hero.current!);
    watch.observe(chart.current!);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (still || paused) return;
    let id = 0;
    let last = performance.now();
    let owed = 0;
    let visible = true;
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    seen.observe(hero.current!);
    const loop = (at: number) => {
      owed = Math.min(owed + Math.max(at - last, 0) / 1000, 0.25);
      last = at;
      const steps = Math.floor(owed / STEP);
      owed -= steps * STEP;
      if (steps > 0 && visible) {
        const on = pressing.current;
        setSim((s) => {
          for (let i = 0; i < steps; i++) s = step(s, on);
          return s;
        });
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(id);
      seen.disconnect();
    };
  }, [still, paused]);

  return (
    <section className="hero" ref={hero}>
      {frame && (
        <svg className="field-art" width={frame.width} height={frame.height} aria-hidden>
          <Plot sim={sim} frame={frame} />
        </svg>
      )}
      <div className="wrap hero-grid">
        <div className="pitch">{children}</div>
        <figure className="demo">
          <div className="phone">
            <div className="screen">
              <p className="app-bar"><b>GNOT / GNS</b><span>100 GNOT</span></p>
              <div className="app-chart" ref={chart}>
                {frame && (
                  <svg width={frame.w} height={frame.h} viewBox={`${frame.left} ${frame.top} ${frame.w} ${frame.h}`} aria-hidden>
                    <Plot sim={sim} frame={frame} labels />
                  </svg>
                )}
              </div>
              <Sheet
                sim={sim}
                press={(on) => { pressing.current = on; }}
                moveNow={() => setSim((s) => (s.phase === "out" ? move(s) : s))}
              />
            </div>
          </div>
          <figcaption>
            Example with made-up prices.
            <button className="text" onClick={() => (still ? setSim((s) => settled(s.round + 1)) : setPaused(!paused))}>
              {still ? "Show the other outcome" : paused ? "Play" : "Pause"}
            </button>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

const isPlaced = (s: Sim) => s.phase === "scoring" || s.phase === "settled";

/** Ranges as bands across time, with the price running through them. */
function Plot({ sim, frame, labels = false }: { sim: Sim; frame: Frame; labels?: boolean }) {
  const now = frame.left + frame.w * 0.62;
  const right = frame.left + frame.w - 14;
  const y = (tick: number) => frame.top + frame.h / 2 - (tick - MIDDLE) * PER_TICK;
  const placed = isPlaced(sim);
  const points = sim.trail
    .map((t, i) => [now - (sim.trail.length - 1 - i) * PER_SAMPLE, y(t)])
    .filter(([x]) => x > -PER_SAMPLE)
    .map(([x, py]) => `${x.toFixed(1)},${py.toFixed(1)}`)
    .join(" ");
  const opened = now - sim.sinceMove * PER_SAMPLE; // slides left with the price
  const band = ([lower, upper]: readonly [number, number]) => ({ y: y(upper), height: y(lower) - y(upper) });
  return (
    <>
      {Array.from({ length: 40 }, (_, i) => 10000 + i * 200).map((t) => (
        <line key={t} className="level" x1={0} x2={frame.width} y1={y(t)} y2={y(t)} />
      ))}
      <rect className={`range ${placed ? "alone" : "agent"}`} x={0} width={frame.width} {...band(OLD)} />
      {placed && <rect className="range agent" x={Math.max(opened, 0)} width={frame.width - Math.max(opened, 0)} {...band(NEW)} />}
      <polyline className="trail" points={points} />
      {labels && (
        <>
          <text x={right} y={y(OLD[1]) + 21} textAnchor="end">{placed ? "Left alone" : "Your range"}</text>
          {placed && <text x={right} y={y(NEW[0]) - 10} textAnchor="end">Agent's range</text>}
          <circle className="dot" cx={now} cy={y(sim.tick)} r={7} />
          <text className="now" x={now + 14} y={y(sim.tick) + 6}>{price(priceAt(sim.tick))}</text>
        </>
      )}
    </>
  );
}

function Sheet({ sim, press, moveNow }: { sim: Sim; press: (on: boolean) => void; moveNow: () => void }) {
  const release = () => press(false);
  if (!isPlaced(sim)) {
    const out = !holds(OLD, sim.tick) || sim.phase === "out";
    return (
      <div className="sheet">
        <h2>{out ? "Earning nothing" : "Earning fees"}</h2>
        <p>{out ? "The price left your range. Play the agent and move it." : "The price is inside your range."}</p>
        <button
          className="button main hold"
          disabled={sim.phase !== "out"}
          style={{ "--held": sim.held } as CSSProperties}
          onPointerDown={() => press(true)} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
          onKeyDown={(e) => (e.key === " " || e.key === "Enter") && press(true)} onKeyUp={release} onBlur={release}
          onClick={(e) => e.detail === 0 && moveNow()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span>Hold to move the range</span>
        </button>
      </div>
    );
  }
  const cents = (n: number) => Math.round(n * 100) / 100; // so the gap matches the two values shown
  const gap = cents(sim.managed) - cents(sim.alone);
  const won = gap >= 0;
  const f = (n: number) => Math.abs(n).toFixed(2);
  const done = sim.phase === "settled";
  return (
    <div className="sheet">
      <h2>
        {done
          ? `${won ? "Agent earns" : "You are paid"} ${f(payout(gap))} GNOT`
          : `Agent ${won ? "ahead" : "behind"} by ${f(gap)}`}
      </h2>
      <dl>
        <div><dt>With the agent</dt><dd>{f(sim.managed)}</dd></div>
        <div><dt>Left alone</dt><dd>{f(sim.alone)}</dd></div>
      </dl>
      {done ? (
        <p>{won ? "That is 20% of what it added." : "That is 20% of the shortfall, from its bond."}</p>
      ) : (
        <div className="timer" style={{ "--done": sim.t / SCORING } as CSSProperties}><span>Keeping score</span></div>
      )}
    </div>
  );
}
