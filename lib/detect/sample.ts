/**
 * Sample mode for detection (no Zerion key): invented tokens for the invented sample apps, with
 * made-up price series. Meridian Lend's token crashes and its receipt token loses its peg, so the
 * Alerts page has something to show. Nothing here is real.
 */
import type { ChartPoint, WatchedToken } from "./types";

const addr = (n: number) => `0x5a3e${n.toString(16).padStart(36, "0")}`;

export const sampleTokens = (): WatchedToken[] => [
  { id: `ethereum:${addr(9101)}`, dappId: "meridian-lend", dappName: "Meridian Lend", chain: "ethereum", address: addr(9101), fungibleId: "sample-mrd", symbol: "MRD", mode: "price", llamaId: null, source: "sample", addedAt: "2026-12-15T00:00:00.000Z" },
  { id: `ethereum:${addr(9102)}`, dappId: "meridian-lend", dappName: "Meridian Lend", chain: "ethereum", address: addr(9102), fungibleId: "sample-musdc", symbol: "mUSDC", mode: "peg-usd", llamaId: null, source: "sample", addedAt: "2026-12-15T00:00:00.000Z" },
  { id: `ethereum:${addr(9103)}`, dappId: "aster-perps", dappName: "Aster Perps", chain: "ethereum", address: addr(9103), fungibleId: "sample-ast", symbol: "AST", mode: "price", llamaId: null, source: "sample", addedAt: "2026-12-15T00:00:00.000Z" },
  { id: `ethereum:${addr(9104)}`, dappId: "lumen-restake", dappName: "Lumen Restake", chain: "ethereum", address: addr(9104), fungibleId: "sample-lmn", symbol: "LMN", mode: "price", llamaId: null, source: "sample", addedAt: "2026-12-15T00:00:00.000Z" },
  { id: `ethereum:${addr(9105)}`, dappId: "quartz-bridge", dappName: "Quartz Bridge", chain: "ethereum", address: addr(9105), fungibleId: "sample-qeth", symbol: "qETH", mode: "peg-eth", llamaId: null, source: "sample", addedAt: "2026-12-15T00:00:00.000Z" },
];

/** 24 hours of 5-minute points ending now; `shape` bends the last hour. */
function series(base: number, wobble: number, shape: (minutesToEnd: number) => number): ChartPoint[] {
  const now = Math.floor(Date.now() / 300_000) * 300;
  return Array.from({ length: 289 }, (_, i) => {
    const t = now - (288 - i) * 300;
    const m = (288 - i) * 5;
    return { t, p: base * (1 + wobble * Math.sin(i / 7)) * shape(m) };
  });
}

const ETH = 3400;
export function sampleChart(fungibleId: string): ChartPoint[] {
  switch (fungibleId) {
    case "eth": return series(ETH, 0.004, (m) => (m < 60 ? 1 - 0.01 * (1 - m / 60) : 1));
    case "sample-mrd": return series(2.4, 0.01, (m) => (m < 25 ? 0.62 : 1));
    case "sample-musdc": return series(1, 0.0005, (m) => (m < 20 ? 0.71 : 1));
    case "sample-ast": return series(0.8, 0.02, () => 1);
    case "sample-lmn": return series(5.1, 0.01, (m) => (m < 60 ? 1 - 0.09 * (1 - m / 60) : 1));
    case "sample-qeth": return series(ETH * 0.994, 0.004, (m) => (m < 60 ? 1 - 0.01 * (1 - m / 60) : 1));
    default: return [];
  }
}
