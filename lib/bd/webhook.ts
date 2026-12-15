/**
 * Zerion transaction webhooks: Zerion POSTs a lead's new transactions to /api/webhooks/zerion, so
 * the pipeline hears about a revoke or a withdrawal minutes after it happens.
 *
 * Signature: X-Signature is base64 RSA-SHA256 over `${X-Timestamp}\n${raw body}\n`, checked against
 * the certificate at X-Certificate-URL, which must be on zerion.io.
 * Free plan: one subscription, at most 5 wallets, expiring after 7 days, so sync re-creates it with
 * the 5 warmest leads' wallets. The callback host must be whitelisted by Zerion for production keys.
 */
import { createVerify } from "node:crypto";
import { docGet, docPut } from "@/lib/store";
import { zsend } from "@/lib/zerion/client";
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

export interface WebhookState { id: string | null; wallets: string[]; expiresAt: string | null; syncedAt: string | null; lastDeliveryAt: string | null; deliveries: number; error: string | null }
export const webhookState = async (): Promise<WebhookState> =>
  (await docGet<WebhookState>("meta", "webhook")) ?? { id: null, wallets: [], expiresAt: null, syncedAt: null, lastDeliveryAt: null, deliveries: 0, error: null };

export const callbackUrl = () => (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/api/webhooks/zerion` : null);

/** The wallets worth watching: open leads you've contacted, most recently active first. */
export function pickWallets(leads: Lead[], max = FREE_WALLETS): string[] {
  const order = leads
    .filter((l) => l.kind === "org" && ["contacted", "replied", "meeting"].includes(l.stage))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const out: string[] = [];
  for (const l of order) for (const w of l.wallets) if (!out.includes(w) && out.length < max) out.push(w);
  return out;
}

export async function syncSubscription(leads: Lead[]): Promise<WebhookState> {
  const state = await webhookState();
  const url = callbackUrl();
  if (!url) throw Object.assign(new Error("Set PUBLIC_URL to the deployed address first; Zerion can't call a local dev server."), { status: 400 });
  const wallets = pickWallets(leads, Number(process.env.ZERION_WEBHOOK_WALLETS) || FREE_WALLETS);
  // the free plan allows a single subscription, so replace it rather than adding another
  if (state.id) await zsend("DELETE", `/tx-subscriptions/${encodeURIComponent(state.id)}`).catch(() => null);
  let next: WebhookState = { ...state, id: null, wallets, expiresAt: null, syncedAt: new Date().toISOString(), error: null };
  if (wallets.length) {
    try {
      const expiresAt = new Date(Date.now() + WEEK - 5 * 60_000).toISOString();
      const created = await zsend<{ data?: { id?: string; attributes?: { expires_at?: string | null } } }>("POST", "/tx-subscriptions", {
        callback_url: url, addresses: wallets, expires_at: expiresAt, filters: { exclude: { is_spam: true } },
      });
      next = { ...next, id: created?.data?.id ?? null, expiresAt: created?.data?.attributes?.expires_at ?? expiresAt };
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
