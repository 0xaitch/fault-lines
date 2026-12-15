"use client";
/** Browser-side helpers: API calls (with the access token if one is saved) and formatting. */

const TOKEN_KEY = "fault-lines-token";

export function savedToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; }
}
export function saveToken(t: string) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const t = savedToken();
  if (t) headers["x-fault-lines-token"] = t;
  const res = await fetch(path, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

export const usd = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const ago = (iso: string) => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400_000);
  return d < 1 ? "today" : d === 1 ? "1 day ago" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

const EXPLORER: Record<string, string> = {
  ethereum: "https://etherscan.io", base: "https://basescan.org", arbitrum: "https://arbiscan.io", optimism: "https://optimistic.etherscan.io",
  "binance-smart-chain": "https://bscscan.com", polygon: "https://polygonscan.com", avalanche: "https://snowtrace.io", xdai: "https://gnosisscan.io",
  linea: "https://lineascan.build", scroll: "https://scrollscan.com",
};
export const txLink = (chain: string, hash: string) => (EXPLORER[chain] ? `${EXPLORER[chain]}/tx/${hash}` : null);
export const addrLink = (chain: string, a: string) => (EXPLORER[chain] ? `${EXPLORER[chain]}/address/${a}` : null);
