/**
 * Pure pipeline logic, tested in logic.test.ts: what a wallet's transaction means for a lead, and
 * which leads need attention now.
 */
import type { Alert } from "@/lib/detect/types";
import type { Activity, Lead, Nudge } from "./types";

/** A Zerion transaction, from GET /transactions or a webhook's `included` (relationships come in both shapes). */
export interface ZTx {
  attributes: {
    operation_type: string;
    hash: string;
    mined_at: string;
    status?: string;
    deleted?: boolean;
    approvals?: { fungible_info?: { symbol?: string } | null; quantity?: { float?: number | null; numeric?: string | null } | null }[] | null;
    transfers?: { fungible_info?: { symbol?: string } | null; direction?: string; value?: number | null }[] | null;
    application_metadata?: { name?: string } | null;
  };
  relationships?: {
    chain?: { data?: { id: string } | null; id?: string };
    dapp?: { data?: { id: string } | null; id?: string } | null;
  };
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);
const BIG_MOVE = 50_000;

/** What this transaction tells you about the lead, or null if it's noise. */
export function classify(tx: ZTx, lead: Pick<Lead, "dappId" | "dappName">): Activity | null {
  const a = tx.attributes;
  if (a.status === "failed" || a.deleted) return null;
  const chain = tx.relationships?.chain?.data?.id ?? tx.relationships?.chain?.id ?? "unknown";
  const dappId = tx.relationships?.dapp?.data?.id ?? tx.relationships?.dapp?.id ?? null;
  const base = { at: a.mined_at, chain, tx: a.hash };
  const symbols = (list: { fungible_info?: { symbol?: string } | null }[]) => [...new Set(list.map((x) => x.fungible_info?.symbol).filter(Boolean))].join(", ");

  const approvals = a.approvals ?? [];
  if (a.operation_type === "approve" && approvals.length && approvals.every((x) => Number(x.quantity?.numeric ?? x.quantity?.float ?? NaN) === 0)) {
    return { ...base, kind: "revoke", text: `revoked ${symbols(approvals) || "an"} approval${approvals.length > 1 ? "s" : ""}` };
  }
  // debt tokens (Aave's variableDebtWETH…) are burned on repayment: not money moving
  const real = (a.transfers ?? []).filter((t) => !/debt/i.test(t.fungible_info?.symbol ?? ""));
  const out = real.filter((t) => t.direction === "out");
  const inn = real.filter((t) => t.direction === "in");
  const value = (list: typeof out) => list.reduce((n, t) => n + (t.value ?? 0), 0);
  if (dappId === lead.dappId) {
    if (a.operation_type === "withdraw") {
      const v = value(inn);
      return { ...base, kind: "withdraw", text: `withdrew ${v ? `${usd(v)} ` : ""}${symbols(inn) ? `${symbols(inn)} ` : ""}from ${lead.dappName}` };
    }
    return { ...base, kind: "app", text: `${a.operation_type} through ${lead.dappName}` };
  }
  if (a.operation_type === "send" && value(out) >= BIG_MOVE) {
    return { ...base, kind: "move-out", text: `moved ${usd(value(out))} ${symbols(out)} out of the wallet` };
  }
  return null;
}

const DAY = 86400_000;
const ago = (iso: string, now: number) => {
  const d = Math.floor((now - Date.parse(iso)) / DAY);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

/** What needs doing for one lead, most urgent first. */
export function nudgesFor(lead: Lead, alerts: Alert[], now = Date.now(), quietDays = 3): Nudge[] {
  if (lead.stage === "won" || lead.stage === "lost") return [];
  const out: Nudge[] = [];
  const n = (key: string, kind: Nudge["kind"], text: string, at: string, priority: number) => {
    if (!lead.dismissed.includes(key)) out.push({ key, leadId: lead.id, leadName: lead.name, kind, text, at, priority });
  };

  const incident = alerts.find((x) => x.dappId === lead.dappId && (x.status === "suspected" || x.status === "confirmed") && x.id !== lead.alertId);
  if (incident) n(`incident:${incident.id}`, "incident", `${lead.dappName} has a ${incident.status === "confirmed" ? "confirmed hack" : "suspected exploit"}. Send ${lead.name} the incident message while it matters.`, incident.createdAt, 5);

  const since = lead.contactedAt ?? lead.createdAt;
  const acted = lead.events.find((e) => e.type === "activity" && e.at >= since);
  if (acted) n(`acted:${acted.tx ?? acted.at}`, "acted", `${lead.name} ${acted.text} ${ago(acted.at, now)}. A good moment to follow up.`, acted.at, 4);

  if (lead.followUpAt && Date.parse(lead.followUpAt) <= now) n(`due:${lead.followUpAt}`, "due", `Follow-up date for ${lead.name} (${lead.followUpAt.slice(0, 10)}).`, lead.followUpAt, 3);

  const replied = lead.events.some((e) => e.type === "reply" && lead.contactedAt && e.at >= lead.contactedAt);
  if (lead.stage === "contacted" && lead.contactedAt && !replied && now - Date.parse(lead.contactedAt) >= quietDays * DAY) {
    n(`quiet:${lead.contactedAt}`, "quiet", `No reply from ${lead.name} since ${ago(lead.contactedAt, now)}. Follow up once, briefly.`, lead.contactedAt, 2);
  }
  if (lead.stage === "new" && now - Date.parse(lead.createdAt) >= 2 * DAY) n(`new:${lead.createdAt}`, "new", `${lead.name} was added ${ago(lead.createdAt, now)} and hasn't been contacted.`, lead.createdAt, 1);
  return out.sort((a, b) => b.priority - a.priority);
}

/** Per incident: how many leads it raised, and how far they got. */
export function incidentProgress(leads: Lead[]): Record<string, { leads: number; contacted: number; replied: number; won: number }> {
  const out: Record<string, { leads: number; contacted: number; replied: number; won: number }> = {};
  for (const l of leads) {
    if (!l.alertId) continue;
    const p = (out[l.alertId] ??= { leads: 0, contacted: 0, replied: 0, won: 0 });
    p.leads++;
    if (l.contactedAt) p.contacted++;
    if (["replied", "meeting", "won"].includes(l.stage)) p.replied++;
    if (l.stage === "won") p.won++;
  }
  return out;
}
