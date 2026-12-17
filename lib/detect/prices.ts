/**
 * Price history for the exploit check from DefiLlama's coins API: free, keyless, ~5-minute points,
 * many tokens per request. It replaces Zerion's day charts as the main source, so the check can run
 * every few minutes without touching the Zerion allowance. Tokens DefiLlama doesn't price fall back
 * to Zerion (see run.ts).
 */
import type { ChartPoint } from "./types";

/** Zerion chain id → DefiLlama chain prefix (only where they differ). */
const LLAMA_CHAIN: Record<string, string> = {
  "binance-smart-chain": "bsc",
  "polygon-zkevm": "polygon_zkevm",
  "zksync-era": "era",
};

export const ETH_COIN = "coingecko:ethereum";
export const llamaCoin = (chain: string, address: string) => `${LLAMA_CHAIN[chain] ?? chain}:${address.toLowerCase()}`;

/** 8 hours of 5-minute points: enough for the 1h change, the 6h sparkline and the peg history. */
const SPAN = 96;
/** DefiLlama allows at most 500 points per request (coins × span). */
const BATCH = Math.max(1, Math.floor(500 / SPAN));

interface LlamaChart { coins?: Record<string, { prices?: { timestamp: number; price: number }[] }> }

/** Pure: DefiLlama's chart reply → points per coin key, oldest first, bad points dropped. */
export function parseCharts(body: LlamaChart): Map<string, ChartPoint[]> {
  const out = new Map<string, ChartPoint[]>();
  for (const [key, v] of Object.entries(body.coins ?? {})) {
    const pts = (v.prices ?? [])
      .filter((p) => Number.isFinite(p.timestamp) && Number.isFinite(p.price) && p.price > 0)
      .map((p) => ({ t: p.timestamp, p: p.price }))
      .sort((a, b) => a.t - b.t);
    if (pts.length) out.set(key.toLowerCase(), pts);
  }
  return out;
}

/** Why the last DefiLlama request failed, if it did (shown in the run summary). */
export let llamaError: string | null = null;

/** Recent price points per coin key (lowercase). Missing coins are simply absent; never throws. */
export async function llamaCharts(coins: string[]): Promise<Map<string, ChartPoint[]>> {
  const out = new Map<string, ChartPoint[]>();
  llamaError = null;
  const unique = [...new Set(coins.map((c) => c.toLowerCase()))];
  for (let i = 0; i < unique.length; i += BATCH) {
    const url = `https://coins.llama.fi/chart/${unique.slice(i, i + BATCH).join(",")}?span=${SPAN}&period=5m`;
    try {
      const res = await fetch(url, { cache: "no-store", headers: { accept: "application/json", "user-agent": "fault-lines-radar" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) {
        llamaError = `DefiLlama prices: HTTP ${res.status}`;
        continue;
      }
      for (const [k, v] of parseCharts((await res.json()) as LlamaChart)) out.set(k, v);
    } catch (err) {
      llamaError = `DefiLlama prices: ${(err as Error).message}`; // those tokens fall back to Zerion
    }
  }
  return out;
}

/** A series is usable if its newest point is under 30 minutes old. */
export const fresh = (pts: ChartPoint[] | undefined, now = Date.now()): pts is ChartPoint[] =>
  !!pts?.length && now / 1000 - pts[pts.length - 1].t < 30 * 60;
