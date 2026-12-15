/**
 * The public contagion report: a frozen snapshot of where watched treasury money sits, which apps
 * many treasuries depend on at once (where one failure spreads), how those apps are controlled,
 * and the incidents of the period. Built from data already cached: no Zerion requests.
 * Organisation names are replaced by "Treasury 1, 2…" unless the publisher turns that off.
 */
import { randomUUID } from "node:crypto";
import { cacheGetMany, docDelete, docGet, docList, docPut } from "@/lib/store";
import { sameProtocol } from "@/lib/detect/confirm";
import { llamaHacks } from "@/lib/detect/llama";
import { allAlerts } from "@/lib/detect/run";
import type { Alert, Hack } from "@/lib/detect/types";
import { buildMap, exposuresFor } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import type { WalletSnapshot, WatchEntry } from "@/lib/radar/types";
import { allSecurity } from "@/lib/security/service";
import type { ControlKind, ProtocolSecurity } from "@/lib/security/types";

const DAY = 86400_000;
const SNAPSHOT_AGE = 7 * DAY;
const LARGEST_MIN_USD = 100_000;

export interface ReportApp {
  dappId: string; dappName: string; valueUsd: number; orgs: number; wallets: number; chains: string[];
  topShare: { org: string; share: number } | null;
  risk: { label: string; risk: number | null; partial: boolean; control: string | null } | null;
  incident: "suspected" | "confirmed" | null;
}
export interface Report {
  id: string;
  title: string;
  createdAt: string;
  dataFrom: string | null;      // oldest scan used
  dataTo: string | null;        // newest scan used
  anonymised: boolean;
  sample: boolean;
  totals: { watchedUsd: number; inAppsUsd: number; wallets: number; scanned: number; orgs: number; apps: number };
  apps: ReportApp[];            // top apps by watched money
  hotspots: { dappName: string; orgs: number; valueUsd: number; risk: string | null }[];   // apps 3+ treasuries depend on
  concentration: { over20: number; over50: number; orgsInApps: number; largest: { org: string; dappName: string; share: number; exposedUsd: number } | null };
  control: Partial<Record<ControlKind, number>>;   // contracts checked, by who can upgrade them
  incidents: { dappName: string; status: string; at: string; source: string; exposedUsd: number; orgs: number }[];
  hacks: { total: number; lostUsd: number; touchingWatched: { name: string; date: string; amountUsd: number | null; watchedUsd: number }[] };
}

const CONTROL_LABEL: Record<ControlKind, string> = { key: "a single key", multisig: "a multisig", timelock: "a timelock", governance: "governance", contract: "an unidentified contract", fixed: "nobody (not upgradeable)", unknown: "unreadable" };
export const controlLabel = (k: ControlKind) => CONTROL_LABEL[k];

/** Pure: everything the report says, from the inputs. Tested in report.test.ts. */
export function buildReport(input: {
  watch: WatchEntry[]; snaps: Map<string, WalletSnapshot>; alerts: Alert[]; security: ProtocolSecurity[]; hacks: Hack[];
  anonymise: boolean; now?: number; title?: string; sample?: boolean;
}): Report {
  const { watch, snaps, alerts, security, hacks, anonymise } = input;
  const now = input.now ?? Date.now();
  const rows = buildMap(watch, snaps);

  // stable pseudonyms: treasuries numbered by size of watched money
  const orgTotal = new Map<string, number>();
  for (const w of watch) orgTotal.set(w.org, (orgTotal.get(w.org) ?? 0) + (snaps.get(w.address)?.totalUsd ?? 0));
  const order = [...orgTotal.entries()].sort((a, b) => b[1] - a[1]).map(([o]) => o);
  const name = (org: string) => (anonymise ? `Treasury ${order.indexOf(org) + 1}` : org);

  const secBy = new Map(security.map((s) => [s.dappId, s]));
  const open = alerts.filter((a) => (a.status === "suspected" || a.status === "confirmed") && now - Date.parse(a.createdAt) < 30 * DAY);
  const apps: ReportApp[] = rows.slice(0, 15).map((r) => {
    const s = secBy.get(r.dappId);
    const worst = s?.contracts.length ? s.factors.find((f) => f.key === "control")?.note ?? null : null;
    const alert = open.find((a) => a.dappId === r.dappId);
    return {
      dappId: r.dappId, dappName: r.dappName, valueUsd: r.valueUsd, orgs: r.orgs, wallets: r.wallets, chains: r.chains,
      topShare: r.top ? { org: name(r.top.org), share: r.top.share } : null,
      risk: s ? { label: s.label, risk: s.risk, partial: s.partial ?? s.contracts.length === 0, control: worst } : null,
      incident: alert ? (alert.status as "suspected" | "confirmed") : null,
    };
  });

  // per organisation: the largest part of its own money in any one app
  let over20 = 0, over50 = 0, orgsInApps = 0;
  let largest: Report["concentration"]["largest"] = null;
  for (const org of order) {
    let best: { dappName: string; share: number; exposedUsd: number } | null = null;
    for (const r of rows) {
      const e = exposuresFor(r.dappId, watch.filter((w) => w.org === org), snaps)[0];
      if (e && (!best || e.share > best.share)) best = { dappName: r.dappName, share: e.share, exposedUsd: e.exposedUsd };
    }
    if (!best) continue;
    orgsInApps++;
    if (best.share >= 0.2) over20++;
    if (best.share >= 0.5) over50++;
    // the headline dependence should be a real amount, not a dust wallet that is 100% in one pool
    if (best.exposedUsd >= LARGEST_MIN_USD && (!largest || best.share > largest.share)) largest = { org: name(org), ...best };
  }

  const control: Report["control"] = {};
  for (const s of security) for (const c of s.contracts) control[c.control.kind] = (control[c.control.kind] ?? 0) + 1;

  const recent = hacks.filter((h) => now - h.date * 1000 < 30 * DAY);
  const touching = recent
    .map((h) => ({ h, row: rows.find((r) => sameProtocol(h.name, r.dappName)) }))
    .filter((x) => x.row)
    .map(({ h, row }) => ({ name: h.name, date: new Date(h.date * 1000).toISOString(), amountUsd: h.amount ?? null, watchedUsd: row!.valueUsd }));

  const times = [...snaps.values()].map((s) => s.fetchedAt).sort();
  return {
    id: randomUUID(),
    title: input.title ?? `Treasury contagion report, ${new Date(now).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`,
    createdAt: new Date(now).toISOString(),
    dataFrom: times[0] ?? null,
    dataTo: times.at(-1) ?? null,
    anonymised: anonymise,
    sample: !!input.sample,
    totals: {
      watchedUsd: [...snaps.values()].reduce((n, s) => n + s.totalUsd, 0),
      inAppsUsd: rows.reduce((n, r) => n + r.valueUsd, 0),
      wallets: watch.length, scanned: snaps.size, orgs: new Set(watch.map((w) => w.org)).size, apps: rows.length,
    },
    apps,
    hotspots: rows.filter((r) => r.orgs >= 3).slice(0, 8).map((r) => ({ dappName: r.dappName, orgs: r.orgs, valueUsd: r.valueUsd, risk: secBy.get(r.dappId)?.label ?? null })),
    concentration: { over20, over50, orgsInApps, largest },
    control,
    incidents: open.map((a) => {
      const r = rows.find((x) => x.dappId === a.dappId);
      return { dappName: a.dappName, status: a.status, at: a.createdAt, source: a.source, exposedUsd: r?.valueUsd ?? 0, orgs: r?.orgs ?? 0 };
    }),
    hacks: { total: recent.length, lostUsd: recent.reduce((n, h) => n + (h.amount ?? 0), 0), touchingWatched: touching },
  };
}

/** Today's report from cached data (scans up to 7 days old). */
export async function currentReport(anonymise = true): Promise<Report> {
  const watch = await watchlist();
  const sample = isSample();
  const snaps = sample
    ? cachedSnapshots(watch)
    : cacheGetMany<WalletSnapshot>(watch.map((w) => `snap:${w.address}`), SNAPSHOT_AGE).then((m) => new Map([...m.values()].map((s) => [s.address, s])));
  const [s, alerts, security, hacks] = await Promise.all([snaps, allAlerts(), allSecurity(), llamaHacks()]);
  return buildReport({ watch, snaps: s, alerts, security, hacks, anonymise, sample });
}

export const publishReport = async (r: Report) => { await docPut("report", r.id, r); return r; };
export const getReport = (id: string) => docGet<Report>("report", id);
export const listReports = async () => (await docList<Report>("report")).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const unpublishReport = (id: string) => docDelete("report", id);

const usd = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);

/** A short post to share the report (X, Telegram, a newsletter), from its own numbers. */
export function summaryPost(r: Report, url: string | null): string {
  const lines = [
    `${r.title}: ${usd(r.totals.watchedUsd)} across ${r.totals.orgs} treasuries, ${usd(r.totals.inAppsUsd)} of it inside DeFi apps.`,
  ];
  const hot = r.hotspots[0];
  if (hot) lines.push(`Biggest fault line: ${hot.orgs} treasuries share ${usd(hot.valueUsd)} in ${hot.dappName}. If it breaks, they all feel it.`);
  if (r.concentration.over20) lines.push(`${r.concentration.over20} of ${r.concentration.orgsInApps} treasuries keep 20%+ of their money in a single app${r.concentration.over50 ? `; ${r.concentration.over50} keep over half` : ""}.`);
  const keys = r.control.key ?? 0;
  if (keys) lines.push(`${keys} contract${keys === 1 ? "" : "s"} holding that money can be upgraded by a single key.`);
  if (r.hacks.touchingWatched.length) lines.push(`${r.hacks.touchingWatched.length} of the month's ${r.hacks.total} hacks hit apps these treasuries use.`);
  lines.push(`Built on the Zerion API.${url ? ` ${url}` : ""}`);
  return lines.join("\n\n");
}
