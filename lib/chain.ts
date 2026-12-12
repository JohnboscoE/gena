// Reads from a Gno node. Used by the agent and the web app, so no dependencies.

export type Value = string | number | bigint | boolean | null | Value[];

export interface Network {
  rpc: string;
  realm: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The node answered, and the answer was an error. Retrying will not help. */
export class ChainError extends Error {}

/** Runs an ABCI query. The public RPC drops requests now and then, so network failures are retried. */
export async function query(rpc: string, path: string, data: string, tries = 5): Promise<string> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    if (i > 0) await sleep(300 * 2 ** i);
    try {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "abci_query",
          params: { path, data: toBase64(data), height: "0", prove: false },
        }),
      });
      const body = await res.json();
      const base = body.result?.response?.ResponseBase;
      if (!base) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      if (base.Error) throw new ChainError(reason(base.Error.value ?? base.Error["@type"], base.Log));
      return fromBase64(base.Data ?? "");
    } catch (e) {
      if (e instanceof ChainError) throw e;
      last = e;
    }
  }
  throw new Error(`could not reach ${rpc}: ${last instanceof Error ? last.message : last}`);
}

/** Evaluates a Gno expression and returns each result as plain data. Structs become arrays of their fields. */
export async function evaluate(rpc: string, pkg: string, expr: string): Promise<Value[]> {
  const out = JSON.parse(await query(rpc, "vm/qeval_json", `${pkg}.${expr}`));
  if (out["@error"]) throw new ChainError(String(out["@error"]));
  return Promise.all(out.results.map((r: Typed) => decode(rpc, r)));
}

interface Typed {
  T?: { "@type": string; value?: string };
  V?: any;
  N?: string;
}

// Gno's numbering of primitive types.
const BOOL = "4";
const STRING = "16";
const INT32 = "512";

async function decode(rpc: string, tv: Typed): Promise<Value> {
  if (tv.V) return decodeValue(rpc, tv.V);
  const kind = tv.T?.["@type"] === "/gno.PrimitiveType" ? tv.T.value : undefined;
  if (tv.N !== undefined) {
    const bytes = Uint8Array.from(atob(tv.N), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    if (kind === BOOL) return bytes[0] !== 0;
    if (kind === INT32) return view.getInt32(0, true);
    return view.getBigInt64(0, true);
  }
  // Zero values are sent without a value.
  if (kind === BOOL) return false;
  if (kind === STRING || tv.T?.["@type"] === "/gno.RefType") return "";
  return kind === undefined ? null : kind === INT32 ? 0 : 0n;
}

async function decodeValue(rpc: string, v: any): Promise<Value> {
  switch (v["@type"]) {
    case "/gno.StringValue":
      return v.value;
    case "/gno.StructValue":
      return Promise.all(v.Fields.map((f: Typed) => decode(rpc, f)));
    case "/gno.ArrayValue":
      return Promise.all((v.List ?? []).map((f: Typed) => decode(rpc, f)));
    case "/gno.SliceValue": {
      const all = (await decodeValue(rpc, v.Base)) as Value[];
      const from = Number(v.Offset);
      return all.slice(from, from + Number(v.Length));
    }
    case "/gno.RefValue": {
      const object = JSON.parse(await query(rpc, "vm/qobject_json", v.ObjectID));
      return decodeValue(rpc, object.value ?? object);
    }
    default:
      return null;
  }
}

/** Picks the useful line out of a node error. */
export function reason(message: string, log = ""): string {
  const text = `${message ?? ""}\n${log ?? ""}`;
  const refused = text.match(/refused: [^\n"\\]+/);
  if (refused) return refused[0];
  const panic = text.match(/VM panic: ([^\n]+)/) ?? text.match(/Data: ([^\n]+)/);
  return (panic?.[1] ?? message ?? "unknown error").slice(0, 300);
}

const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

/** Time of the latest block, in unix seconds. Local clocks can be wrong, and the realm goes by this one. */
export async function chainTime(rpc: string): Promise<number> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "status", params: {} }),
      });
      return Math.floor(Date.parse((await res.json()).result.sync_info.latest_block_time) / 1000);
    } catch (e) {
      if (i >= 4) throw new Error(`could not reach ${rpc}: ${(e as Error).message}`);
      await sleep(300 * 2 ** i);
    }
  }
}

/** The address a package holds funds under: bech32 of the first 20 bytes of sha256("pkgPath:" + path). */
export async function packageAddress(path: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pkgPath:" + path)));
  return bech32("g", hash.slice(0, 20));
}

function bech32(prefix: string, bytes: Uint8Array): string {
  const alphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const hrp = [...prefix].map((c) => c.charCodeAt(0) >> 5).concat(0, [...prefix].map((c) => c.charCodeAt(0) & 31));
  const check = polymod([...hrp, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  for (let i = 0; i < 6; i++) words.push((check >> (5 * (5 - i))) & 31);
  return prefix + "1" + words.map((w) => alphabet[w]).join("");
}

function polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= gen[i];
  }
  return chk >>> 0;
}
