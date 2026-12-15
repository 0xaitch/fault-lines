/**
 * The pipeline: leads stored as documents, actions on them, and on-chain activity from a lead's
 * wallets (checked on demand through Zerion, or pushed by Zerion's webhook).
 */
import { randomUUID } from "node:crypto";
import { docDelete, docGet, docList, docPut } from "@/lib/store";
import { allAlerts } from "@/lib/detect/run";
import { isSample } from "@/lib/radar/service";
import { zget } from "@/lib/zerion/client";
import { classify, nudgesFor, type ZTx } from "./logic";
import { STAGES, type Lead, type LeadEvent, type Stage } from "./types";

export const MAX_ACTIVITY_WALLETS = 5;

export const listLeads = async () => (await docList<Lead>("lead")).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const getLead = (id: string) => docGet<Lead>("lead", id);
export const deleteLead = (id: string) => docDelete("lead", id);

async function save(lead: Lead, ...events: Omit<LeadEvent, "at">[]): Promise<Lead> {
  const at = new Date().toISOString();
  const next = { ...lead, updatedAt: at, events: [...events.map((e) => ({ ...e, at })), ...lead.events].slice(0, 200) };
  await docPut("lead", lead.id, next);
  return next;
}

export interface NewLead { kind: Lead["kind"]; name: string; dappId: string; dappName: string; wallets: string[]; exposedUsd: number; message: string; incident: boolean }

/** Adds a lead, or returns the open one already there for the same name and app. */
export async function createLead(input: NewLead): Promise<{ lead: Lead; existed: boolean }> {
  const leads = await listLeads();
  const same = leads.find((l) => l.kind === input.kind && l.name === input.name && l.dappId === input.dappId && l.stage !== "won" && l.stage !== "lost");
  if (same) return { lead: same, existed: true };
  const alert = input.incident ? (await allAlerts()).find((a) => a.dappId === input.dappId && (a.status === "suspected" || a.status === "confirmed")) : undefined;
  const now = new Date().toISOString();
  const lead: Lead = {
    id: randomUUID(), kind: input.kind, name: input.name, dappId: input.dappId, dappName: input.dappName, alertId: alert?.id ?? null,
    wallets: input.wallets.slice(0, 20), exposedUsd: input.exposedUsd, stage: "new", contact: "", message: input.message,
    createdAt: now, updatedAt: now, contactedAt: null, followUpAt: null, dismissed: [], activityCheckedAt: null,
    events: [{ at: now, type: "created", text: alert ? `Added from the ${input.dappName} incident` : `Added from the ${input.dappName} ${input.kind === "org" ? "drill" : "security check"}` }],
  };
  await docPut("lead", lead.id, lead);
  return { lead, existed: false };
}

export type LeadAction =
  | { action: "stage"; stage: Stage }
  | { action: "sent"; message: string }
  | { action: "reply"; text: string }
  | { action: "note"; text: string }
  | { action: "edit"; contact?: string; message?: string; followUpAt?: string | null }
  | { action: "dismiss"; key: string };

export async function act(id: string, a: LeadAction): Promise<Lead | null> {
  const lead = await getLead(id);
  if (!lead) return null;
  const now = new Date().toISOString();
  switch (a.action) {
    case "stage":
      if (!STAGES.includes(a.stage) || a.stage === lead.stage) return lead;
      return save({ ...lead, stage: a.stage, contactedAt: lead.contactedAt ?? (a.stage !== "new" && a.stage !== "lost" ? now : null) }, { type: "stage", text: `Moved to ${a.stage}` });
    case "sent":
      return save({ ...lead, message: a.message, stage: lead.stage === "new" ? "contacted" : lead.stage, contactedAt: lead.contactedAt ?? now }, { type: "message", text: a.message });
    case "reply":
      return save({ ...lead, stage: lead.stage === "new" || lead.stage === "contacted" ? "replied" : lead.stage, contactedAt: lead.contactedAt ?? now }, { type: "reply", text: a.text });
    case "note":
      return save(lead, { type: "note", text: a.text });
    case "edit":
      return save({
        ...lead,
        contact: a.contact ?? lead.contact,
        message: a.message ?? lead.message,
        followUpAt: a.followUpAt === undefined ? lead.followUpAt : a.followUpAt,
      });
    case "dismiss":
      return save({ ...lead, dismissed: [...new Set([...lead.dismissed, a.key])].slice(-100) });
  }
}

/** Adds activity events a lead hasn't seen yet (by transaction). Returns how many were new. */
async function addActivity(lead: Lead, txs: ZTx[], via: "check" | "webhook"): Promise<{ lead: Lead; added: number }> {
  const seen = new Set(lead.events.map((e) => e.tx).filter(Boolean));
  const fresh: LeadEvent[] = [];
  for (const tx of txs) {
    const a = classify(tx, lead);
    if (!a || seen.has(a.tx)) continue;
    seen.add(a.tx);
    fresh.push({ at: a.at, type: "activity", text: a.text, chain: a.chain, tx: a.tx, via });
  }
  if (!fresh.length) return { lead, added: 0 };
  const events = [...fresh, ...lead.events].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 200);
  const next = { ...lead, events, updatedAt: new Date().toISOString() };
  await docPut("lead", lead.id, next);
  return { lead: next, added: fresh.length };
}

/** Reads each wallet's transactions since first contact (one ordinary Zerion request per wallet). */
export async function checkActivity(id: string): Promise<{ lead: Lead; added: number; zerionCalls: number } | null> {
  let lead = await getLead(id);
  if (!lead) return null;
  const since = Date.parse(lead.contactedAt ?? lead.createdAt);
  const wallets = lead.wallets.slice(0, MAX_ACTIVITY_WALLETS);
  const txs: ZTx[] = [];
  let calls = 0;
  if (isSample()) {
    // invented: the first sample wallet revokes its approval an hour after contact
    if (wallets[0]) txs.push({ attributes: { operation_type: "approve", hash: `0x${"5a".repeat(31)}01`, mined_at: new Date(Math.min(Date.now(), since + 3600_000)).toISOString(), approvals: [{ fungible_info: { symbol: "USDC" }, quantity: { numeric: "0" } }] }, relationships: { chain: { data: { id: "ethereum" } } } });
  } else {
    for (const w of wallets) {
      const body = await zget<{ data: ZTx[] }>(`/wallets/${w}/transactions/`, {
        "filter[min_mined_at]": String(since), "filter[trash]": "only_non_trash", "page[size]": "50", currency: "usd",
      });
      calls++;
      txs.push(...body.data);
    }
  }
  const r = await addActivity(lead, txs, "check");
  lead = { ...r.lead, activityCheckedAt: new Date().toISOString() };
  await docPut("lead", lead.id, lead);
  return { lead, added: r.added, zerionCalls: calls };
}

/** A webhook delivery: new transactions of one wallet, matched to every lead watching it. */
export async function ingestWebhook(address: string, txs: ZTx[]): Promise<number> {
  let added = 0;
  for (const lead of await listLeads()) {
    if (!lead.wallets.includes(address.toLowerCase())) continue;
    added += (await addActivity(lead, txs, "webhook")).added;
  }
  return added;
}

export async function allNudges() {
  const [leads, alerts] = await Promise.all([listLeads(), allAlerts()]);
  return leads.flatMap((l) => nudgesFor(l, alerts)).sort((a, b) => b.priority - a.priority || b.at.localeCompare(a.at));
}
