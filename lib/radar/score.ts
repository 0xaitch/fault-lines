/**
 * Fit score, 0–100, for an exposed organisation in a drill. Plain arithmetic, so every point can be
 * explained. Weights follow the blueprint. Factors that couldn't be measured (protocol security
 * before the app is checked) are left out and the rest are scaled up to fill 100.
 */
import type { CheckedApproval, Exposure, PositionType } from "./types";

export const WEIGHTS = {
  approvals: 25,   // open approvals still live (money that can still be drained)
  security: 25,    // how likely the protocol is to break (Phase 3 risk, 0-100)
  share: 20,       // share of their own money inside the app
  dollars: 15,     // dollar size of the exposure
  path: 5,         // locked inside the app vs. merely holding a token
  fit: 10,         // fit with your firm's services (neutral until a firm profile is connected)
} as const;
export type Factor = keyof typeof WEIGHTS;

/** log scale between lo and hi dollars → 0..1 */
const logScale = (usd: number, lo: number, hi: number) =>
  usd <= lo ? 0 : usd >= hi ? 1 : Math.log10(usd / lo) / Math.log10(hi / lo);

const PATH: Record<PositionType, number> = { deposit: 1, staked: 1, locked: 1, investment: 0.8, reward: 0.4, wallet: 0.3, loan: 0 };

export interface ScoreBreakdown {
  score: number;
  parts: { factor: Factor; value: number; weight: number; points: number; note: string }[];
  atRiskUsd: number;
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);

export function scoreExposure(e: Exposure, approvals: CheckedApproval[] | null, security: { risk: number | null; label: string } | null = null): ScoreBreakdown {
  const live = (approvals ?? []).filter((a) => a.status === "live");
  const atRiskUsd = live.reduce((n, a) => n + a.atRiskUsd, 0);
  const raw: Record<Factor, { value: number | null; note: string }> = {
    approvals: approvals === null
      ? { value: null, note: "not checked yet" }
      : { value: live.length ? Math.max(0.5, logScale(atRiskUsd, 1e3, 1e6)) : 0, note: live.length ? `${live.length} live, ${usd(atRiskUsd)} drainable` : "none live" },
    security: security?.risk == null ? { value: null, note: "protocol not checked yet" } : { value: security.risk / 100, note: `${security.label} protocol risk (${security.risk}/100)` },
    share: { value: Math.min(1, e.share / 0.25), note: `${Math.round(e.share * 100)}% of their money` },
    dollars: { value: logScale(e.exposedUsd, 1e4, 1e7), note: usd(e.exposedUsd) },
    path: { value: Math.max(0, ...e.types.map((t) => PATH[t])), note: e.types.join(", ") },
    fit: { value: 0.5, note: "neutral: no firm profile connected" },
  };
  const measured = (Object.keys(WEIGHTS) as Factor[]).filter((f) => raw[f].value !== null);
  const scale = 100 / measured.reduce((n, f) => n + WEIGHTS[f], 0);
  const parts = (Object.keys(WEIGHTS) as Factor[]).map((f) => {
    const v = raw[f].value;
    const weight = v === null ? 0 : WEIGHTS[f] * scale;
    return { factor: f, value: v ?? 0, weight, points: (v ?? 0) * weight, note: raw[f].note };
  });
  return { score: Math.round(parts.reduce((n, p) => n + p.points, 0)), parts, atRiskUsd };
}

export { usd as formatUsd };
