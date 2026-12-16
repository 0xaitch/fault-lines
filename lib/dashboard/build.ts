import type { Lead } from "../bd/types";
import { STAGES } from "../bd/types";
import type { Alert, Check, WatchedToken } from "../detect/types";
import type { MapRow, WalletSnapshot } from "../radar/types";
import type { ControlKind, ProtocolSecurity } from "../security/types";

/**
 * The dashboard: every number on it, built from cached data only.
 * Scores are 0–100. Risk is "higher = worse"; coverage is "higher = better". Nothing here is invented:
 * an app with no rating is counted as unrated, never as low risk.
 */

export interface DashInput {
  now: number;
  rows: MapRow[];
  snaps: WalletSnapshot[];
  wallets: number;
  orgs: number;
  security: ProtocolSecurity[];
  alerts: Alert[];
  checks: Check[];
  tokens: WatchedToken[];
  leads: Lead[] | null;            // null: pipeline locked (no access token)
  quota: { dayLimit: number | null; dayRemaining: number | null; advancedLimit: number | null; advancedRemaining: number | null; seenAt: string } | null;
}

export interface AppPoint { dappId: string; dappName: string; valueUsd: number; risk: number | null; label: string; partial: boolean }
export interface Coverage { key: string; label: string; value: number; note: string }

export interface Dashboard {
  /** value-weighted protocol risk across rated money; null when nothing is rated */
  risk: { score: number | null; label: "high" | "medium" | "low" | "unknown"; ratedUsd: number; apps: number };
  coverage: Coverage[];
  totals: { watchedUsd: number; inAppsUsd: number; apps: number; wallets: number; scanned: number; orgs: number };
  byRisk: { high: number; medium: number; low: number; none: number };
  apps: AppPoint[];                 // every app on the map, largest money first
  chains: { chain: string; valueUsd: number }[];
  types: { type: string; valueUsd: number }[];
  control: { kind: ControlKind; valueUsd: number; contracts: number }[];
  detection: { ok: number; watch: number; suspected: number; openAlerts: number; tokens: number };
  concentration: { top5Share: number; topApp: { name: string; share: number } | null };
  pipeline: { stages: { stage: string; count: number; valueUsd: number }[]; open: number; won: number } | null;
  quota: { standard: { left: number; limit: number } | null; advanced: { left: number; limit: number } | null; seenAt: string } | null;
}

const OPEN = new Set(["suspected", "confirmed"]);
export const riskLabel = (r: number | null): Dashboard["risk"]["label"] => (r === null ? "unknown" : r >= 55 ? "high" : r >= 30 ? "medium" : "low");

export function buildDashboard(x: DashInput): Dashboard {
  const sec = new Map(x.security.map((s) => [s.dappId, s]));
  const inApps = x.rows.reduce((n, r) => n + r.valueUsd, 0);
  const watched = x.snaps.reduce((n, s) => n + s.totalUsd, 0);

  const apps: AppPoint[] = x.rows
    .map((r) => {
      const s = sec.get(r.dappId);
      return { dappId: r.dappId, dappName: r.dappName, valueUsd: r.valueUsd, risk: s?.risk ?? null, label: s?.label ?? "unknown", partial: s ? (s.partial ?? s.contracts.length === 0) : false };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const byRisk = { high: 0, medium: 0, low: 0, none: 0 };
  let ratedUsd = 0, weighted = 0, ratedApps = 0;
  for (const a of apps) {
    if (a.risk === null || a.label === "unknown") { byRisk.none += a.valueUsd; continue; }
    byRisk[a.label as "high" | "medium" | "low"] += a.valueUsd;
    ratedUsd += a.valueUsd;
    weighted += a.risk * a.valueUsd;
    ratedApps++;
  }
  const score = ratedUsd > 0 ? Math.round(weighted / ratedUsd) : null;

  // money in apps, by chain and by position type
  const chainMap = new Map<string, number>(), typeMap = new Map<string, number>();
  for (const s of x.snaps) for (const h of s.holdings) {
    if (!h.dappId) continue;
    chainMap.set(h.chain, (chainMap.get(h.chain) ?? 0) + h.valueUsd);
    typeMap.set(h.type, (typeMap.get(h.type) ?? 0) + h.valueUsd);
  }
  const sorted = (m: Map<string, number>) => [...m].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

  // who can upgrade the contracts holding watched money
  const ctl = new Map<ControlKind, { valueUsd: number; contracts: number }>();
  for (const s of x.security) for (const c of s.contracts) {
    const e = ctl.get(c.control.kind) ?? { valueUsd: 0, contracts: 0 };
    e.valueUsd += c.valueUsd; e.contracts++;
    ctl.set(c.control.kind, e);
  }

  // detection: the latest check per watched token, and incidents opened in the last 7 days
  const detection = { ok: 0, watch: 0, suspected: 0, tokens: x.tokens.length, openAlerts: x.alerts.filter((a) => OPEN.has(a.status) && x.now - Date.parse(a.createdAt) < 7 * 86400_000).length };
  for (const c of x.checks) detection[c.level]++;

  const fresh = x.snaps.filter((s) => x.now - Date.parse(s.fetchedAt) < 86400_000).length;
  const watchedApps = new Set(x.tokens.map((t) => t.dappId));
  const detectUsd = apps.filter((a) => watchedApps.has(a.dappId)).reduce((n, a) => n + a.valueUsd, 0);
  const measuredUsd = apps.filter((a) => a.risk !== null && a.label !== "unknown" && !a.partial).reduce((n, a) => n + a.valueUsd, 0);
  // never round a gap away: 99.6% shows as 99, not 100, and 0.4% as 1, not 0
  const share = (n: number, d: number) => {
    if (d <= 0) return 0;
    const p = Math.round((n / d) * 100);
    return n < d ? Math.max(n > 0 ? 1 : 0, Math.min(p, 99)) : p;
  };
  const coverage: Coverage[] = [
    { key: "scanned", label: "Wallets scanned", value: share(x.snaps.length, x.wallets), note: `${x.snaps.length} of ${x.wallets} wallets have a scan on file` },
    { key: "rated", label: "Money rated", value: share(ratedUsd, inApps), note: `${share(ratedUsd, inApps)}% of money inside apps sits in an app with a risk score` },
    { key: "measured", label: "Contracts read", value: share(measuredUsd, inApps), note: `${share(measuredUsd, inApps)}% of money inside apps is in an app whose contracts we read, not an estimate` },
    { key: "detect", label: "Exploit watch", value: share(detectUsd, inApps), note: `${share(detectUsd, inApps)}% of money inside apps is in an app with a token we price-check` },
    { key: "fresh", label: "Fresh scans", value: share(fresh, x.snaps.length), note: `${share(fresh, x.snaps.length)}% of scans are under a day old` },
  ];

  const top5 = apps.slice(0, 5).reduce((n, a) => n + a.valueUsd, 0);
  const pipeline = x.leads === null ? null : {
    stages: STAGES.map((stage) => {
      const ls = x.leads!.filter((l) => l.stage === stage);
      return { stage, count: ls.length, valueUsd: ls.reduce((n, l) => n + l.exposedUsd, 0) };
    }),
    open: x.leads.filter((l) => !["won", "lost"].includes(l.stage)).length,
    won: x.leads.filter((l) => l.stage === "won").length,
  };
  const q = x.quota;
  const pair = (left: number | null, limit: number | null) => (left === null || limit === null ? null : { left, limit });

  return {
    risk: { score, label: riskLabel(score), ratedUsd, apps: ratedApps },
    coverage,
    totals: { watchedUsd: watched, inAppsUsd: inApps, apps: apps.length, wallets: x.wallets, scanned: x.snaps.length, orgs: x.orgs },
    byRisk,
    apps,
    chains: sorted(chainMap).map(([chain, valueUsd]) => ({ chain, valueUsd })),
    types: sorted(typeMap).map(([type, valueUsd]) => ({ type, valueUsd })),
    control: [...ctl].map(([kind, e]) => ({ kind, ...e })).sort((a, b) => b.valueUsd - a.valueUsd || b.contracts - a.contracts),
    detection,
    concentration: { top5Share: inApps > 0 ? top5 / inApps : 0, topApp: apps[0] && inApps > 0 ? { name: apps[0].dappName, share: apps[0].valueUsd / inApps } : null },
    pipeline,
    quota: q ? { standard: pair(q.dayRemaining, q.dayLimit), advanced: pair(q.advancedRemaining, q.advancedLimit), seenAt: q.seenAt } : null,
  };
}
