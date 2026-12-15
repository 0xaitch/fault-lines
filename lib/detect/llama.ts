/**
 * DefiLlama, free and keyless: the hack list (confirmation) and protocol listings (which token
 * belongs to an app). /hacks answers without a key today but isn't in DefiLlama's documented free
 * endpoints, so a failure here only means "not confirmed yet", never an error.
 */
import { baseName, nameKey, sameKey, sameProtocol, type NameKey } from "./confirm";
import type { Hack } from "./types";

const cache = new Map<string, { at: number; data: unknown }>();
async function cached<T>(url: string, ttlMs: number): Promise<T | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T;
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return (hit?.data as T) ?? null;
    const data = (await res.json()) as T;
    cache.set(url, { at: Date.now(), data });
    return data;
  } catch {
    return (hit?.data as T) ?? null;
  }
}

export const llamaHacks = async (): Promise<Hack[]> => (await cached<Hack[]>("https://api.llama.fi/hacks", 30 * 60_000)) ?? [];

export interface LlamaProtocol {
  id: string; name: string; address?: string | null; symbol?: string | null; parentProtocol?: string; tvl?: number | null;
  audits?: string | null; audit_links?: string[]; listedAt?: number | null; forkedFrom?: string[]; category?: string | null;
  // reference links, used by the protocol directory
  url?: string | null; twitter?: string | null; github?: string[] | null; description?: string | null; slug?: string | null; chains?: string[];
}
export const llamaProtocols = async (): Promise<LlamaProtocol[]> => (await cached<LlamaProtocol[]>("https://api.llama.fi/protocols", 6 * 3600_000)) ?? [];

/** DefiLlama chain prefixes → Zerion chain ids (the ones that differ). */
const CHAIN: Record<string, string> = { bsc: "binance-smart-chain", avax: "avalanche", arbitrum: "arbitrum", optimism: "optimism", op: "optimism", gnosis: "xdai", xdai: "xdai", polygon: "polygon", base: "base", ethereum: "ethereum", eth: "ethereum", linea: "linea", scroll: "scroll" };

export interface TokenSuggestion { dappId: string; dappName: string; chain: string; address: string; symbol: string | null; llamaId: string }

/**
 * The app's own token, from its DefiLlama listing (the `address` field, "0x…" on Ethereum or
 * "chain:0x…"). Largest-TVL listing with the same base name wins.
 */
export async function suggestToken(dappId: string, dappName: string): Promise<TokenSuggestion | null> {
  const list = await llamaProtocols();
  const matches = list
    .filter((p) => p.address && sameProtocol(p.name, dappName) && baseName(p.name).length >= 3)
    .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
  for (const p of matches) {
    const raw = p.address!.trim();
    const m = raw.match(/^(?:([a-z0-9_-]+):)?(0x[0-9a-fA-F]{40})$/);
    if (!m) continue;
    const chain = m[1] ? CHAIN[m[1].toLowerCase()] : "ethereum";
    if (!chain) continue;
    return { dappId, dappName, chain, address: m[2].toLowerCase(), symbol: p.symbol && p.symbol !== "-" ? p.symbol : null, llamaId: p.id };
  }
  return null;
}

/** The app's DefiLlama listing: same base name, largest TVL first. */
export async function findProtocol(dappName: string): Promise<LlamaProtocol | null> {
  return findProtocolIn(await llamaProtocols(), dappName);
}

/** Same match against a list already loaded, for callers matching many apps at once. */
export function findProtocolIn(list: LlamaProtocol[], dappName: string): LlamaProtocol | null {
  const want = nameKey(dappName);
  let best: LlamaProtocol | null = null;
  for (const { p, key, parent } of keyed(list)) {
    const hit = sameKey(key, want) || (want.base.length >= 3 && parent === want.base && !(key.version && want.version && key.version !== want.version));
    if (hit && (!best || (p.tvl ?? 0) > (best.tvl ?? 0))) best = p;
  }
  return best;
}

// each protocol's name reduced once per list (the list is replaced when DefiLlama's cache refreshes)
const KEYED = new WeakMap<LlamaProtocol[], { p: LlamaProtocol; key: NameKey; parent: string }[]>();
function keyed(list: LlamaProtocol[]) {
  let k = KEYED.get(list);
  if (!k) {
    k = list.map((p) => ({ p, key: nameKey(p.name), parent: p.parentProtocol ? baseName(p.parentProtocol.replace(/^parent#/, "")) : "" }));
    KEYED.set(list, k);
  }
  return k;
}
