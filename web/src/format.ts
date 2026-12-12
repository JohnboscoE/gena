export const symbol = (token: string) => {
  const s = token.slice(token.lastIndexOf(".") + 1);
  return s === "wugnot" ? "GNOT" : s;
};

/** Every token Gena has been used with so far has six decimals, like GNOT itself. */
const DECIMALS = 6;

export function amount(units: number, digits = 4): string {
  return (units / 10 ** DECIMALS).toLocaleString("en", { maximumFractionDigits: digits });
}

/** An amount small enough to vanish at four decimals keeps all of them. */
export const exact = (units: number) => amount(units, Math.abs(units) < 10_000 ? DECIMALS : 4);

export function price(p: number): string {
  return p >= 100 ? p.toFixed(0) : p >= 0.01 ? p.toPrecision(4) : p.toExponential(2);
}

export const percent = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

export function signed(ppm: number): string {
  return `${ppm < 0 ? "−" : "+"}${(Math.abs(ppm) / 10000).toFixed(3)}%`;
}

export const short = (address: string) => (address.length > 14 ? `${address.slice(0, 7)}…${address.slice(-5)}` : address);

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.ceil(seconds))} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} hours`;
  return `${Math.round(seconds / 86400)} days`;
}

export const when = (unix: number) =>
  new Date(unix * 1000).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
