import { useEffect, useRef, useState } from "react";
import { priceAt } from "../../lib/math";
import { price } from "./format";

interface Bar {
  label: string;
  lower: number;
  upper: number;
  kind: "agent" | "alone";
}

/** Price ranges on one axis, with the current price drawn across them. */
export function Ranges({ bars, tick, span, unit }: { bars: Bar[]; tick: number; span: [number, number]; unit: string }) {
  // Drawn at its real width so the text stays readable on a phone.
  const svg = useRef<SVGSVGElement>(null);
  const [W, setW] = useState(1000);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setW(Math.max(e.contentRect.width, 240)));
    watch.observe(svg.current!);
    return () => watch.disconnect();
  }, []);
  const rowHeight = 74;
  const top = 46;
  const H = top + bars.length * rowHeight + 34;
  const x = (t: number) => ((Math.min(Math.max(t, span[0]), span[1]) - span[0]) / (span[1] - span[0])) * W;
  const at = x(tick);
  const side = at > W * 0.75 ? "end" : at < W * 0.25 ? "start" : "middle";
  return (
    <svg ref={svg} className="ranges" height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={describe(bars, tick, unit)}>
      {bars.map((b, i) => {
        const y = top + i * rowHeight;
        const inside = tick >= b.lower && tick < b.upper;
        const left = x(b.lower);
        const width = Math.max(x(b.upper) - left, 4);
        return (
          <g key={b.label}>
            <line x1={0} x2={W} y1={y + 42} y2={y + 42} stroke="currentColor" strokeOpacity={0.25} strokeWidth={2} />
            <rect
              x={left} y={y + 28} width={width} height={28} rx={14}
              fill={b.kind === "agent" ? "var(--brass)" : "var(--alone)"}
              fillOpacity={inside ? 1 : 0.28}
              stroke={b.kind === "agent" ? "var(--brass)" : "var(--alone)"} strokeWidth={2}
            />
          </g>
        );
      })}
      <g className="price" transform={`translate(${at} 0)`}>
        <line y1={30} y2={H - 30} stroke="currentColor" strokeWidth={3} />
        <text y={20} fontSize={21} fontWeight={800} textAnchor={side}>
          {price(priceAt(tick))} {unit}
        </text>
      </g>
      {bars.map((b, i) => (
        <text key={b.label} x={Math.min(x(b.lower), W - 220)} y={top + i * rowHeight + 18} fontSize={19}>
          <tspan fontWeight={700}>{b.label}</tspan>
          <tspan dx={10} className="soft">{tick >= b.lower && tick < b.upper ? "earning fees" : "out of range"}</tspan>
        </text>
      ))}
      <text x={0} y={H - 6} fontSize={16} className="soft">{price(priceAt(span[0]))}</text>
      <text x={W} y={H - 6} fontSize={16} textAnchor="end" className="soft">{price(priceAt(span[1]))}</text>
    </svg>
  );
}

function describe(bars: Bar[], tick: number, unit: string): string {
  const parts = bars.map((b) => `${b.label} range ${price(priceAt(b.lower))} to ${price(priceAt(b.upper))}`);
  return `Price ${price(priceAt(tick))} ${unit}. ${parts.join(". ")}.`;
}

/** A view wide enough to show every range and the price. */
export function spanOf(...ticks: number[]): [number, number] {
  const lo = Math.min(...ticks);
  const hi = Math.max(...ticks);
  const pad = Math.max((hi - lo) * 0.12, 60);
  return [lo - pad, hi + pad];
}
