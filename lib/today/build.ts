/**
 * The Today view: everything that needs attention, from every part of the app, in one ranked list.
 * Pure: the route gathers cached data and passes it in, so this spends no Zerion requests and is easy to test.
 *
 * Ranking, highest first:
 *   incidents on the map (100) > hacks touching the map (92) > incident follow-ups (90) > "they acted" (85)
 *   > tokens drifting from ETH (75) > follow-ups due (70) > single-key control (65) > high-risk protocols (55)
 *   > concentrated treasuries (50) > quiet leads (45) > not yet contacted (35)
 */
import { sameProtocol } from "../detect/confirm";
import type { Alert, Check, Hack } from "../detect/types";
import type { Lead, Nudge } from "../bd/types";
import type { MapRow } from "../radar/types";
import type { ProtocolSecurity } from "../security/types";

export type Tone = "crit" | "warn" | "accent" | "neutral";
export interface TodayItem {
  id: string;
  kind: "incident" | "hack" | "followup" | "watch" | "control" | "risk" | "concentration";
  tone: Tone;
  label: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  at: string | null;
  priority: number;
  dismiss?: { leadId: string; key: string };  // pipeline items can be marked done from Today
}
export interface Upkeep { id: string; text: string; href: string; action: string }

export interface TodayInput {
  now: number;
  rows: MapRow[];
  alerts: Alert[];
  checks: Check[];
  hacks: Hack[];
  security: ProtocolSecurity[];
  nudges: Nudge[] | null;          // null: pipeline locked (no access token)
  leads: Lead[] | null;
  wallets: number;
  scanned: number;
  tokens: number;
  lastRunAt: string | null;
  intervalMinutes: number;
}

export interface Today {
  items: TodayItem[];
  upkeep: Upkeep[];
  counts: { incidents: number; followups: number; risks: number };
  pipelineLocked: boolean;
}

const DAY = 86400_000;
const usd = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const drill = (id: string, suffix = "") => `/drill/${encodeURIComponent(id)}${suffix}`;

const NUDGE: Record<Nudge["kind"], { priority: number; tone: Tone; label: string }> = {
  incident: { priority: 90, tone: "crit", label: "Incident follow-up" },
  acted: { priority: 85, tone: "accent", label: "They acted" },
  due: { priority: 70, tone: "warn", label: "Follow-up due" },
  quiet: { priority: 45, tone: "neutral", label: "No reply" },
  new: { priority: 35, tone: "neutral", label: "Not contacted" },
};

export function buildToday(x: TodayInput): Today {
  const rows = new Map(x.rows.map((r) => [r.dappId, r]));
  const exposure = (id: string) => {
    const r = rows.get(id);
    return r ? `${usd(r.valueUsd)} of watched money across ${plural(r.orgs, "organisation")}` : "Not on your map";
  };
  const items: TodayItem[] = [];

  // 1. open incidents from the last week
  const open = x.alerts.filter((a) => (a.status === "suspected" || a.status === "confirmed") && x.now - Date.parse(a.createdAt) < 7 * DAY);
  for (const a of open) {
    const reached = x.leads?.filter((l) => l.alertId === a.id) ?? [];
    const progress = reached.length ? ` · ${plural(reached.length, "lead")}, ${reached.filter((l) => l.contactedAt).length} contacted` : x.leads ? " · nobody contacted yet" : "";
    items.push({
      id: `alert:${a.id}`, kind: "incident", tone: "crit", label: a.status === "confirmed" ? "Hacked" : "Suspected exploit",
      title: a.dappName, detail: `${exposure(a.dappId)}. ${a.reason}${progress}`,
      href: drill(a.dappId, "?mode=incident"), action: "Who is exposed", at: a.createdAt, priority: a.status === "confirmed" ? 100 : 98,
    });
  }

  // 2. hacks in the last week on apps on the map that have no alert yet
  for (const h of x.hacks.filter((h) => x.now - h.date * 1000 < 7 * DAY)) {
    const row = x.rows.find((r) => sameProtocol(h.name, r.dappName));
    if (!row || open.some((a) => a.dappId === row.dappId)) continue;
    items.push({
      id: `hack:${h.name}:${h.date}`, kind: "hack", tone: "crit", label: "Hacked",
      title: row.dappName, detail: `${h.name} was hacked${h.amount ? ` for ${usd(h.amount)}` : ""}${h.technique ? ` (${h.technique})` : ""}. ${exposure(row.dappId)}.`,
      href: drill(row.dappId, "?mode=incident"), action: "Who is exposed", at: new Date(h.date * 1000).toISOString(), priority: 92,
    });
  }

  // 3. pipeline: everything specific, and the not-yet-contacted folded into one line when there are several
  const nudges = x.nudges ?? [];
  const fresh = nudges.filter((n) => n.kind === "new");
  for (const n of fresh.length > 2 ? nudges.filter((n) => n.kind !== "new") : nudges) {
    const k = NUDGE[n.kind];
    items.push({ id: `nudge:${n.leadId}:${n.key}`, kind: "followup", tone: k.tone, label: k.label, title: n.leadName, detail: n.text, href: `/pipeline/${n.leadId}`, action: "Open lead", at: n.at, priority: k.priority, dismiss: { leadId: n.leadId, key: n.key } });
  }
  if (fresh.length > 2) {
    items.push({
      id: "nudge:new", kind: "followup", tone: "neutral", label: "Not contacted", title: `${plural(fresh.length, "lead")} waiting for a first message`,
      detail: fresh.slice(0, 3).map((n) => n.leadName).join(", ") + (fresh.length > 3 ? "…" : ""), href: "/pipeline", action: "Pipeline", at: null, priority: 35,
    });
  }

  // 4. tokens drifting from ETH (not yet an exploit)
  for (const c of x.checks.filter((c) => c.level === "watch" && !open.some((a) => a.dappId === c.dappId))) {
    items.push({ id: `watch:${c.tokenId}`, kind: "watch", tone: "warn", label: "Price watch", title: `${c.symbol} · ${rows.get(c.dappId)?.dappName ?? c.dappId}`, detail: `${c.reason}. ${exposure(c.dappId)}.`, href: "/alerts", action: "Alerts", at: c.at, priority: 75 });
  }

  // 5. protocol risk, only where watched money sits
  const flagged = new Set<string>();
  for (const s of x.security) {
    const row = rows.get(s.dappId);
    if (!row?.valueUsd) continue;
    const key = s.contracts.find((c) => c.control.kind === "key");
    if (key) {
      flagged.add(s.dappId);
      items.push({ id: `key:${s.dappId}`, kind: "control", tone: "warn", label: "Single key", title: `${row.dappName}: one key can change the code`, detail: `${key.name ?? "A contract"} on ${key.chain} is upgradeable by a single address. ${exposure(s.dappId)}.`, href: drill(s.dappId, "#security"), action: "Review", at: s.checkedAt, priority: 65 });
    }
  }
  const high = x.security.filter((s) => s.label === "high" && !flagged.has(s.dappId) && rows.get(s.dappId)?.valueUsd)
    .sort((a, b) => rows.get(b.dappId)!.valueUsd - rows.get(a.dappId)!.valueUsd).slice(0, 3);
  for (const s of high) {
    flagged.add(s.dappId);
    items.push({ id: `risk:${s.dappId}`, kind: "risk", tone: "warn", label: "High risk", title: `${rows.get(s.dappId)!.dappName} · risk ${s.risk}`, detail: `${exposure(s.dappId)}${(s.partial ?? s.contracts.length === 0) ? ". Estimate from track record: contracts not read" : ""}${s.hacks.length ? `. ${plural(s.hacks.length, "past hack")}` : ""}.`, href: drill(s.dappId, "#security"), action: "Review", at: s.checkedAt, priority: 55 + Math.min(4, Math.log10(rows.get(s.dappId)!.valueUsd) / 3) });
  }

  // 6. treasuries with half their money in one app that isn't rated low risk
  const label = new Map(x.security.map((s) => [s.dappId, s.label]));
  const concentrated = x.rows.filter((r) => r.top && r.top.share >= 0.5 && r.top.valueUsd >= 100_000 && ["medium", "high"].includes(label.get(r.dappId) ?? ""))
    .sort((a, b) => b.top!.valueUsd - a.top!.valueUsd).slice(0, 3);
  for (const r of concentrated) {
    items.push({ id: `conc:${r.dappId}:${r.top!.org}`, kind: "concentration", tone: "neutral", label: "Concentrated", title: `${r.top!.org} keeps ${Math.round(r.top!.share * 100)}% of its money in ${r.dappName}`, detail: `${usd(r.top!.valueUsd)} in an app rated ${label.get(r.dappId)} risk. A reason to talk.`, href: drill(r.dappId), action: "Open", at: null, priority: 50 });
  }

  items.sort((a, b) => b.priority - a.priority || (b.at ?? "").localeCompare(a.at ?? ""));

  // keeping the data fresh: shown apart, so chores never outrank findings
  const upkeep: Upkeep[] = [];
  if (!x.nudges) upkeep.push({ id: "token", text: "Follow-ups are hidden: save your access token to see the pipeline here.", href: "/watchlist", action: "Add token" });
  if (x.wallets === 0) upkeep.push({ id: "watchlist", text: "Your watchlist is empty, so there is nothing to watch yet.", href: "/watchlist", action: "Set up" });
  else if (x.scanned < x.wallets) upkeep.push({ id: "scan", text: `${plural(x.wallets - x.scanned, "wallet")} not scanned in the last day.`, href: "/map", action: "Scan" });
  if (x.tokens === 0 && x.rows.length) upkeep.push({ id: "tokens", text: "No tokens watched, so exploit detection is off.", href: "/alerts", action: "Watch tokens" });
  else if (x.tokens && (!x.lastRunAt || x.now - Date.parse(x.lastRunAt) > 3 * x.intervalMinutes * 60_000)) upkeep.push({ id: "detect", text: x.lastRunAt ? "Exploit checks haven't run recently." : "Exploit checks have never run.", href: "/alerts", action: "Check now" });
  const checked = new Set(x.security.map((s) => s.dappId));
  const unchecked = x.rows.slice(0, 10).filter((r) => !checked.has(r.dappId)).length;
  if (unchecked) upkeep.push({ id: "security", text: `${plural(unchecked, "of your top 10 apps", "of your top 10 apps")} ${unchecked === 1 ? "has" : "have"} no security check.`, href: "/map", action: "Check" });

  return {
    items, upkeep, pipelineLocked: !x.nudges,
    counts: {
      incidents: items.filter((i) => i.kind === "incident" || i.kind === "hack").length,
      followups: nudges.filter((n) => n.kind !== "new").length,
      risks: items.filter((i) => i.kind === "control" || i.kind === "risk" || i.kind === "watch").length,
    },
  };
}
