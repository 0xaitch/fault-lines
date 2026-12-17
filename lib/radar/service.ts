/**
 * Fault Lines' server-side operations. Each reads Zerion (or the sample data when no key is set),
 * caches what it read, and hands pure functions (exposure.ts, score.ts) the result.
 *
 * Zerion calls per wallet:  scan = portfolio + complex positions (cached 24h);
 *                           drill check = approvals history + plain positions (cached 6h / 1h);
 *                           wallet view = the same, plus complex positions.
 */
import { allowanceOf, balanceOf, supportsChain, toUnits, UNLIMITED } from "@/lib/chain";
import { cacheGet, cacheGetMany, cacheSet, listWatch } from "@/lib/store";
import * as zerion from "@/lib/zerion/client";
import { grossUsd } from "./exposure";
import { sampleApprovals, sampleSimple, sampleSnapshot, sampleWatch } from "./sample";
import type { ApprovalEvent, CheckedApproval, Holding, WalletSnapshot, WatchEntry } from "./types";

export const isSample = () => !zerion.hasZerionKey();

const DAY = 86400_000;
const SNAP_TTL = DAY;
const APPROVALS_TTL = 6 * 3600_000;
const SIMPLE_TTL = 3600_000;

export async function watchlist(): Promise<WatchEntry[]> {
  const list = await listWatch();
  return list.length || !isSample() ? list : sampleWatch();
}

/* ---------------- scan ---------------- */

/** Snapshot of one wallet, from cache unless older than a day (or force). */
export async function snapshot(address: string, force = false): Promise<WalletSnapshot> {
  if (isSample()) return sampleSnapshot(address);
  const key = `snap:${address}`;
  if (!force) {
    const hit = await cacheGet<WalletSnapshot>(key, SNAP_TTL);
    if (hit) return hit;
  }
  // app positions first: they count against Zerion's smaller daily cap, so if that's used up the
  // portfolio call isn't wasted
  const holdings = await zerion.positions(address, "only_complex");
  const totalUsd = await zerion.portfolioTotal(address);
  const snap: WalletSnapshot = { address, fetchedAt: new Date().toISOString(), totalUsd, holdings };
  await cacheSet(key, snap);
  return snap;
}

/**
 * A watched wallet just transacted (Zerion webhook): rescan it now rather than waiting for the daily
 * sweep. Several deliveries in a row (one per transaction) only cost one rescan per 10 minutes.
 */
export async function rescanWatched(address: string): Promise<boolean> {
  if (isSample()) return false;
  const addr = address.toLowerCase();
  if (!(await watchlist()).some((w) => w.address === addr)) return false;
  if (await cacheGet<WalletSnapshot>(`snap:${addr}`, 10 * 60_000)) return false;
  try {
    await snapshot(addr, true);
    return true;
  } catch (err) {
    console.error("[rescan]", (err as Error).message);
    return false;
  }
}

/** Cached snapshots for the given wallets (no Zerion calls). */
export async function cachedSnapshots(watch: WatchEntry[]): Promise<Map<string, WalletSnapshot>> {
  if (isSample()) return new Map(watch.map((w) => [w.address, sampleSnapshot(w.address)]));
  const hits = await cacheGetMany<WalletSnapshot>(watch.map((w) => `snap:${w.address}`), SNAP_TTL);
  return new Map([...hits.values()].map((s) => [s.address, s]));
}

/* ---------------- approvals ---------------- */

async function approvalEvents(address: string): Promise<ApprovalEvent[]> {
  if (isSample()) return sampleApprovals(address);
  const key = `appr:${address}`;
  const hit = await cacheGet<ApprovalEvent[]>(key, APPROVALS_TTL);
  if (hit) return hit;
  const events = await zerion.approvals(address);
  await cacheSet(key, events);
  return events;
}

/** Plain token balances, for pricing what an approval can pull. */
export async function simpleHoldings(address: string): Promise<Holding[]> {
  if (isSample()) return sampleSimple(address);
  const key = `simple:${address}`;
  const hit = await cacheGet<Holding[]>(key, SIMPLE_TTL);
  if (hit) return hit;
  const hs = await zerion.positions(address, "only_simple");
  await cacheSet(key, hs);
  return hs;
}

/** Newest event per (chain, token, spender): later approvals replace earlier ones. */
export function latestPerSpender(events: ApprovalEvent[]): ApprovalEvent[] {
  const seen = new Map<string, ApprovalEvent>();
  for (const e of events) {
    const k = `${e.chain}:${e.tokenAddress}:${e.spender}`;
    const prev = seen.get(k);
    if (!prev || Date.parse(e.minedAt) > Date.parse(prev.minedAt)) seen.set(k, e);
  }
  return [...seen.values()].sort((a, b) => Date.parse(b.minedAt) - Date.parse(a.minedAt));
}

/**
 * Approvals of a wallet, optionally only those made through one app, each confirmed on-chain:
 * the history says an approval was given, the chain says whether it is still live.
 */
export async function checkedApprovals(address: string, dappId?: string, limit = 40): Promise<CheckedApproval[]> {
  const events = latestPerSpender(await approvalEvents(address)).filter((e) => !dappId || e.dappId === dappId).slice(0, limit);
  if (!events.length) return [];
  const prices = new Map((await simpleHoldings(address)).filter((h) => h.tokenAddress).map((h) => [`${h.chain}:${h.tokenAddress}`, h.price]));

  return Promise.all(events.map(async (e): Promise<CheckedApproval> => {
    const s = (e as ApprovalEvent & { sample?: { allowance: number; balance: number; price: number } }).sample;
    if (s) {
      const unlimited = s.allowance === Infinity;
      const live = s.allowance > 0;
      const { sample: _drop, ...plain } = e as ApprovalEvent & { sample?: unknown };
      void _drop;
      return { ...plain, status: live ? "live" : "revoked", unlimited, allowance: unlimited ? null : s.allowance, balance: s.balance,
        atRiskUsd: live ? Math.min(unlimited ? Infinity : s.allowance, s.balance) * s.price : 0 };
    }
    if (!supportsChain(e.chain)) return { ...e, status: "unchecked", unlimited: false, allowance: null, balance: null, atRiskUsd: 0 };
    const [allow, bal] = await Promise.all([
      allowanceOf(e.chain, e.tokenAddress, address, e.spender),
      balanceOf(e.chain, e.tokenAddress, address),
    ]);
    if (allow === null) return { ...e, status: "unchecked", unlimited: false, allowance: null, balance: null, atRiskUsd: 0 };
    const unlimited = allow >= UNLIMITED;
    const allowance = unlimited ? null : toUnits(allow, e.decimals);
    const balance = bal === null ? null : toUnits(bal, e.decimals);
    const price = prices.get(`${e.chain}:${e.tokenAddress}`) ?? 0;
    const pullable = balance === null ? 0 : unlimited ? balance : Math.min(allowance ?? 0, balance);
    return { ...e, status: allow > 0n ? "live" : "revoked", unlimited, allowance, balance, atRiskUsd: allow > 0n ? pullable * price : 0 };
  }));
}

/* ---------------- wallet view ---------------- */

export interface WalletFlag { level: "high" | "medium" | "info"; text: string }

export interface WalletView {
  address: string;
  org: string | null;
  totalUsd: number;
  apps: { dappId: string; dappName: string; valueUsd: number; share: number; chains: string[] }[];
  approvals: CheckedApproval[];
  flags: WalletFlag[];
  sample: boolean;
  /** Set when part of the view couldn't be read (e.g. the daily app-positions cap is used up). */
  notice: string | null;
}

const STALE_DAYS = 200;

/** Risk flags for one wallet, from its app positions and its checked approvals. Pure. */
export function walletFlags(totalUsd: number, apps: WalletView["apps"], approvals: CheckedApproval[], now = Date.now()): WalletFlag[] {
  const flags: WalletFlag[] = [];
  const top = apps[0];
  if (top && top.share >= 0.3) flags.push({ level: "high", text: `${Math.round(top.share * 100)}% of this wallet sits in one app, ${top.dappName}.` });
  const live = approvals.filter((a) => a.status === "live");
  const unlimited = live.filter((a) => a.unlimited && (a.balance ?? 0) > 0);
  if (unlimited.length) flags.push({ level: "high", text: `${unlimited.length} unlimited approval${unlimited.length > 1 ? "s" : ""} on tokens this wallet holds.` });
  const held = new Set(apps.map((a) => a.dappId));
  const stale = live.filter((a) => now - Date.parse(a.minedAt) > STALE_DAYS * DAY && (!a.dappId || !held.has(a.dappId)));
  if (stale.length) flags.push({ level: "medium", text: `${stale.length} live approval${stale.length > 1 ? "s" : ""} older than ${STALE_DAYS} days to apps this wallet no longer uses.` });
  if (!flags.length && totalUsd > 0) flags.push({ level: "info", text: "No concentration or open-approval issues found." });
  return flags;
}

export async function walletView(address: string): Promise<WalletView> {
  const watch = await watchlist();
  const approvals = await checkedApprovals(address);
  let snap: WalletSnapshot;
  let notice: string | null = null;
  try {
    snap = await snapshot(address);
  } catch (err) {
    // app positions use Zerion's small daily cap; without them the total and approvals still work
    if (!(err as { daily?: boolean }).daily) throw err;
    notice = (err as Error).message.replace(/,? so no new wallets can be scanned today/, "").replace(/ Drills and the wallet view.*$/, "") +
      " Showing the wallet's total and its approvals; positions inside apps will appear after the reset.";
    snap = { address, fetchedAt: new Date().toISOString(), totalUsd: isSample() ? 0 : await zerion.portfolioTotal(address), holdings: [] };
  }
  const byDapp = new Map<string, WalletView["apps"][number]>();
  for (const h of snap.holdings) {
    if (!h.dappId || h.type === "loan") continue;
    const a = byDapp.get(h.dappId) ?? { dappId: h.dappId, dappName: h.dappName ?? h.dappId, valueUsd: 0, share: 0, chains: [] };
    a.valueUsd += h.valueUsd;
    if (!a.chains.includes(h.chain)) a.chains.push(h.chain);
    byDapp.set(h.dappId, a);
  }
  const gross = grossUsd(snap);
  const apps = [...byDapp.values()].map((a) => ({ ...a, share: gross > 0 ? Math.min(1, a.valueUsd / gross) : 0 })).sort((a, b) => b.valueUsd - a.valueUsd);
  return {
    address,
    org: watch.find((w) => w.address === address)?.org ?? null,
    totalUsd: snap.totalUsd,
    apps,
    approvals,
    flags: walletFlags(snap.totalUsd, apps, approvals),
    sample: isSample(),
    notice,
  };
}
