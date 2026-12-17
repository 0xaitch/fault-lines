/**
 * Zerion transaction webhooks: Zerion POSTs a lead's new transactions to /api/webhooks/zerion, so
 * the pipeline hears about a revoke or a withdrawal minutes after it happens.
 *
 * Signature: X-Signature is base64 RSA-SHA256 over `${X-Timestamp}\n${raw body}\n`, checked against
 * the certificate at X-Certificate-URL, which must be on zerion.io.
 * Free plan: one subscription, at most 5 wallets, expiring after 7 days, so sync re-creates it with
 * the warmest leads' wallets, then fills any free slots with the largest watched treasury wallets
 * (a delivery for one of those rescans it at once). The callback host must be whitelisted by Zerion
 * for production keys.
 */
import { createVerify } from "node:crypto";
import { docGet, docPut } from "@/lib/store";
import { zget, zsend } from "@/lib/zerion/client";
import { cachedSnapshots, watchlist } from "@/lib/radar/service";
import type { Lead } from "./types";

export const FREE_WALLETS = 5;
const WEEK = 7 * 86400_000;

/** Pure check of one delivery against a PEM certificate. */
export function verifySignature(rawBody: string, timestamp: string, signatureB64: string, certPem: string): boolean {
  try {
    const v = createVerify("RSA-SHA256");
    v.update(`${timestamp}\n${rawBody}\n`);
    return v.verify(certPem, signatureB64, "base64"); // a certificate or public key PEM
  } catch {
    return false;
  }
}

const certs = new Map<string, string>();
export async function zerionCert(url: string): Promise<string | null> {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || !(u.hostname === "zerion.io" || u.hostname.endsWith(".zerion.io"))) return null;
  const hit = certs.get(u.href);
  if (hit) return hit;
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const pem = await res.text();
    if (!pem.includes("BEGIN CERTIFICATE")) return null;
    certs.set(u.href, pem);
    return pem;
  } catch {
    return null;
  }
}

/** Deliveries older than this are refused (replays). */
export const freshTimestamp = (ts: string, now = Date.now()) => Math.abs(now - Date.parse(ts)) < 10 * 60_000;

export interface WebhookState { id: string | null; wallets: string[]; expiresAt: string | null; syncedAt: string | null; lastDeliveryAt: string | null; deliveries: number; error: string | null; untrackable?: string[] }
export const webhookState = async (): Promise<WebhookState> =>
  (await docGet<WebhookState>("meta", "webhook")) ?? { id: null, wallets: [], expiresAt: null, syncedAt: null, lastDeliveryAt: null, deliveries: 0, error: null };

export const callbackUrl = () => (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/api/webhooks/zerion` : null);

/** Pure: lead wallets first, then the largest treasury wallets (by last scanned value) to fill the slots. */
export function fillWallets(fromLeads: string[], treasuries: { address: string; totalUsd: number }[], max = FREE_WALLETS, skip: string[] = []): string[] {
  const out = fromLeads.filter((w) => !skip.includes(w)).slice(0, max);
  for (const t of [...treasuries].sort((a, b) => b.totalUsd - a.totalUsd)) {
    if (out.length >= max) break;
    const a = t.address.toLowerCase();
    if (!out.includes(a) && !skip.includes(a)) out.push(a);
  }
  return out;
}

export const walletSlots = () => Number(process.env.ZERION_WEBHOOK_WALLETS) || FREE_WALLETS;

/** What the subscription would watch now: warm leads, then the biggest treasuries. */
export async function chooseWallets(leads: Lead[], skip?: string[]): Promise<string[]> {
  const watch = await watchlist();
  const snaps = await cachedSnapshots(watch);
  const untrackable = skip ?? (await webhookState()).untrackable ?? [];
  return fillWallets(pickWallets(leads, walletSlots()), [...snaps.values()].map((s) => ({ address: s.address, totalUsd: s.totalUsd })), walletSlots(), untrackable);
}

/** The wallets worth watching: open leads you've contacted, most recently active first. */
export function pickWallets(leads: Lead[], max = FREE_WALLETS): string[] {
  const order = leads
    .filter((l) => l.kind === "org" && ["contacted", "replied", "meeting"].includes(l.stage))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const out: string[] = [];
  for (const l of order) for (const w of l.wallets) if (!out.includes(w) && out.length < max) out.push(w);
  return out;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Retry a Zerion write that was throttled (429), up to 3 times, 10 seconds apart. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= 3 || !/throttled|rate limit|too many/i.test((err as Error).message)) throw err;
      await pause(10_000);
    }
  }
}

/** Zerion answers a created subscription either bare or wrapped in `data`. */
type SubReply = { id?: string; attributes?: { expires_at?: string | null }; data?: { id?: string; attributes?: { expires_at?: string | null } } } | null;
export const subId = (r: SubReply) => r?.id ?? r?.data?.id ?? null;
const subExpiry = (r: SubReply) => r?.attributes?.expires_at ?? r?.data?.attributes?.expires_at ?? null;

/** Delete every subscription on the key (the free plan allows one), including any left by a failed sync. */
async function clearSubscriptions(known: string | null) {
  const ids = new Set<string>(known ? [known] : []);
  try {
    const list = await zget<{ data?: { id: string }[] }>("/tx-subscriptions", {});
    for (const s of list.data ?? []) ids.add(s.id);
  } catch { /* listing is best effort */ }
  for (const id of ids) await zsend("DELETE", `/tx-subscriptions/${encodeURIComponent(id)}`).catch(() => null);
}

export async function syncSubscription(leads: Lead[]): Promise<WebhookState> {
  const state = await webhookState();
  const url = callbackUrl();
  if (!url) throw Object.assign(new Error("Set PUBLIC_URL to the deployed address first; Zerion can't call a local dev server."), { status: 400 });
  const untrackable = new Set(state.untrackable ?? []);
  let wallets = await chooseWallets(leads, [...untrackable]);
  // the free plan allows a single subscription, so replace it rather than adding another
  await clearSubscriptions(state.id);
  let next: WebhookState = { ...state, id: null, wallets, expiresAt: null, syncedAt: new Date().toISOString(), error: null };
  if (wallets.length) {
    const expiresAt = new Date(Date.now() + WEEK - 5 * 60_000).toISOString();
    const create = (addresses: string[]) => zsend<SubReply>("POST", "/tx-subscriptions", {
      callback_url: url, addresses, expires_at: expiresAt, filters: { exclude: { is_spam: true } },
    });
    try {
      let created: SubReply = null;
      // Zerion refuses the whole list if one address is "untrackable" (some contracts): find those
      // one at a time (paced, the free plan throttles bursts), remember them, refill the slots, retry
      for (let round = 0; round < 6 && !subId(created); round++) {
        try {
          created = await withRetry(() => create(wallets));
        } catch (err) {
          if (!/untrackable/i.test((err as Error).message)) throw err;
          for (const w of wallets) {
            await pause(2500);
            const one = await withRetry(() => create([w])).catch((e: Error) => {
              if (/untrackable/i.test(e.message)) untrackable.add(w);
              return null;
            });
            const id = subId(one);
            if (id) await withRetry(() => zsend("DELETE", `/tx-subscriptions/${encodeURIComponent(id)}`)).catch(() => null);
          }
          wallets = await chooseWallets(leads, [...untrackable]);
          next = { ...next, wallets, untrackable: [...untrackable] };
          if (!wallets.length) throw err;
          await pause(2500);
        }
      }
      if (!subId(created)) throw new Error("Couldn't find wallets Zerion can track yet; sync again to keep looking");
      next = { ...next, id: subId(created), expiresAt: subExpiry(created) ?? expiresAt };
    } catch (err) {
      next = { ...next, error: (err as Error).message.slice(0, 200) };
    }
  }
  await docPut("meta", "webhook", next);
  return next;
}

export async function noteDelivery() {
  const s = await webhookState();
  await docPut("meta", "webhook", { ...s, lastDeliveryAt: new Date().toISOString(), deliveries: s.deliveries + 1 });
}

/** Re-create the subscription when it's missing or expires within a day; at most one try a day. */
export async function renewIfDue(leads: Lead[]): Promise<WebhookState | null> {
  if (!callbackUrl()) return null;
  const s = await webhookState();
  const soon = !s.id || !s.expiresAt || Date.parse(s.expiresAt) - Date.now() < 86400_000;
  const triedToday = s.syncedAt && Date.now() - Date.parse(s.syncedAt) < 86400_000;
  if (!soon || triedToday) return null;
  return syncSubscription(leads);
}
