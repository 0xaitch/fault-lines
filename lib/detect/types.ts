/** Phase 2 shapes: tokens watched per app, the latest check of each, and alerts. */

export interface ChartPoint { t: number; p: number }  // unix seconds, USD price

/**
 * price = the app's own token: alert on a sharp drop that ETH doesn't share.
 * peg   = a receipt or pegged token: alert when it slips off its peg (to USD or to ETH).
 */
export type WatchMode = "price" | "peg-usd" | "peg-eth";

export interface WatchedToken {
  id: string;                  // `${chain}:${address}`
  dappId: string;              // Zerion app id it belongs to
  dappName: string;
  chain: string;
  address: string;
  fungibleId: string;          // Zerion fungible id, for charts
  symbol: string;
  mode: WatchMode;
  llamaId: string | null;      // DefiLlama protocol id, to match its hack list
  source: "manual" | "DefiLlama" | "sample";
  addedAt: string;
}

export type Level = "ok" | "watch" | "suspected";

export interface Assessment {
  level: Level;
  reason: string;
  price: number;
  change1h: number | null;      // token, fraction (-0.38 = -38%)
  ethChange1h: number | null;
  pegDeviation: number | null;  // peg modes: price / peg - 1
}

export interface Check extends Assessment {
  tokenId: string;
  dappId: string;
  symbol: string;
  at: string;
  spark: number[];              // last 6 hours, ~5-minute steps, for a sparkline
  ethSpark: number[];
  priceSource?: "DefiLlama" | "Zerion"; // where the price points came from (older checks: Zerion)
}

export type AlertStatus = "suspected" | "confirmed" | "unconfirmed" | "dismissed";

export interface Alert {
  id: string;
  dappId: string;
  dappName: string;
  tokenId: string | null;       // null when raised from the hack list alone
  symbol: string | null;
  status: AlertStatus;
  source: "price check" | "DefiLlama hack list";
  reason: string;
  createdAt: string;
  updatedAt: string;
  spark: number[];
  ethSpark: number[];
  confirmation: { name: string; date: string; amountUsd: number | null; technique: string | null; source: "DefiLlama" } | null;
}

export interface Hack { date: number; name: string; amount?: number | null; technique?: string | null; defillamaId?: string | null; chain?: string[] }
