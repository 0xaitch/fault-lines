/**
 * Is a watched token showing signs of an exploit? Pure functions over Zerion's 5-minute price
 * points, tested in assess.test.ts.
 *
 * A drained protocol shows up as its own token crashing, or its receipt token (what depositors
 * hold) losing its peg, while the wider market doesn't move. Comparing against ETH over the same
 * hour filters out market-wide dumps.
 */
import type { Assessment, ChartPoint, WatchMode } from "./types";

export const THRESHOLDS = {
  dropSuspected: -0.25,   // token down 25% in an hour…
  gapSuspected: -0.2,     // …and at least 20 points worse than ETH
  dropWatch: -0.12,
  gapWatch: -0.1,
  pegSuspected: -0.03,    // 3% under its peg…
  pegWatch: -0.01,
  pegWasFine: -0.01,      // …having been within 1% earlier in the day (a new depeg, not an old one)
};

/** Price `minutes` before the last point; null if the series doesn't reach back that far. */
export function priceAgo(points: ChartPoint[], minutes: number): number | null {
  const last = points.at(-1);
  if (!last) return null;
  const target = last.t - minutes * 60;
  let base: ChartPoint | null = null;
  for (const pt of points) {
    if (pt.t <= target) base = pt;
    else break;
  }
  return base ? base.p : null;
}

export function changeOver(points: ChartPoint[], minutes: number): number | null {
  const last = points.at(-1);
  const base = priceAgo(points, minutes);
  return last && base && base > 0 ? last.p / base - 1 : null;
}

const pct = (x: number) => {
  const r = Math.round(x * 100);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)}%`;
};

/** Token price divided by ETH's at the nearest earlier point (for ETH-pegged tokens). */
export function inEth(points: ChartPoint[], eth: ChartPoint[]): ChartPoint[] {
  const out: ChartPoint[] = [];
  let j = 0;
  for (const pt of points) {
    while (j + 1 < eth.length && eth[j + 1].t <= pt.t) j++;
    if (eth[j] && eth[j].p > 0) out.push({ t: pt.t, p: pt.p / eth[j].p });
  }
  return out;
}

export function assess(symbol: string, mode: WatchMode, points: ChartPoint[], eth: ChartPoint[]): Assessment {
  const T = THRESHOLDS;
  const last = points.at(-1);
  if (!last) return { level: "ok", reason: "No price data", price: 0, change1h: null, ethChange1h: null, pegDeviation: null };
  const change1h = changeOver(points, 60);
  const ethChange1h = changeOver(eth, 60);

  if (mode === "price") {
    if (change1h === null) return { level: "ok", reason: "Not enough price history yet", price: last.p, change1h, ethChange1h, pegDeviation: null };
    const gap = change1h - (ethChange1h ?? 0);
    const reason = `${symbol} ${pct(change1h)} in 1h while ETH ${ethChange1h === null ? "unknown" : pct(ethChange1h)}`;
    const level = change1h <= T.dropSuspected && gap <= T.gapSuspected ? "suspected" : change1h <= T.dropWatch && gap <= T.gapWatch ? "watch" : "ok";
    return { level, reason, price: last.p, change1h, ethChange1h, pegDeviation: null };
  }

  const series = mode === "peg-eth" ? inEth(points, eth) : points;
  const now = series.at(-1);
  if (!now) return { level: "ok", reason: "No ETH price to compare with", price: last.p, change1h, ethChange1h, pegDeviation: null };
  const deviation = now.p - 1;
  const hourAgo = now.t - 3600;
  const wasFine = series.some((pt) => pt.t < hourAgo && pt.p - 1 > T.pegWasFine);
  const unit = mode === "peg-eth" ? "ETH" : "$";
  const shown = mode === "peg-eth" ? `${now.p.toFixed(3)} ETH` : `$${now.p.toFixed(3)}`;
  const reason = `${symbol} at ${shown}, ${pct(deviation)} off its ${unit === "$" ? "$1" : "1 ETH"} peg`;
  const level = deviation <= T.pegSuspected && wasFine ? "suspected" : deviation <= T.pegWatch ? "watch" : "ok";
  return { level, reason, price: last.p, change1h, ethChange1h, pegDeviation: deviation };
}

/** Every nth point of the last `hours`, for a sparkline. */
export function spark(points: ChartPoint[], hours = 6, max = 48): number[] {
  const last = points.at(-1);
  if (!last) return [];
  const recent = points.filter((pt) => pt.t >= last.t - hours * 3600);
  const step = Math.max(1, Math.ceil(recent.length / max));
  return recent.filter((_, i) => i % step === 0 || i === recent.length - 1).map((pt) => pt.p);
}
