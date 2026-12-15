/**
 * The security layer for one app: find its contracts, read who controls them, look it up on
 * DefiLlama, grade it. Costs no Zerion requests: contracts come from scans and approvals already
 * cached (Zerion's pool_address on positions, and the spenders approved through the app); the
 * checks themselves use Blockscout, public RPC nodes and DefiLlama. Results are kept 7 days.
 */
import { cacheGetMany, docGet, docList, docPut } from "@/lib/store";
import { supportsChain } from "@/lib/chain";
import { sameProtocol } from "@/lib/detect/confirm";
import { findProtocol, llamaHacks } from "@/lib/detect/llama";
import { isSample, watchlist } from "@/lib/radar/service";
import type { ApprovalEvent, WalletSnapshot } from "@/lib/radar/types";
import { grade } from "./grade";
import { checkContract } from "./onchain";
import { sampleSecurity, sampleSecurityAll } from "./sample";
import type { ContractCandidate, ContractCheck, ProtocolSecurity } from "./types";

export const SECURITY_TTL = 7 * 86400_000;
const LOOKBACK = 30 * 86400_000;
const MAX_CONTRACTS = 6;

export async function cachedSecurity(dappId: string): Promise<ProtocolSecurity | null> {
  if (isSample()) return sampleSecurity(dappId);
  return docGet<ProtocolSecurity>("security", dappId);
}
export async function allSecurity(): Promise<ProtocolSecurity[]> {
  return isSample() ? sampleSecurityAll() : docList<ProtocolSecurity>("security");
}
export const isFresh = (s: ProtocolSecurity | null) => !!s && Date.now() - Date.parse(s.checkedAt) < SECURITY_TTL;

/** Contracts added by hand for an app (when scans haven't revealed any). */
export const manualContracts = async (dappId: string) => (await docGet<ContractCandidate[]>("contracts", dappId)) ?? [];
export async function addManualContract(dappId: string, c: ContractCandidate) {
  const list = (await manualContracts(dappId)).filter((x) => !(x.chain === c.chain && x.address === c.address));
  await docPut("contracts", dappId, [...list, c]);
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);

/** The app's contracts on readable chains: added by hand, then where watched money sits, then approved spenders. */
export async function candidates(dappId: string): Promise<ContractCandidate[]> {
  const watch = await watchlist();
  const [snaps, appr, manual] = await Promise.all([
    cacheGetMany<WalletSnapshot>(watch.map((w) => `snap:${w.address}`), LOOKBACK),
    cacheGetMany<ApprovalEvent[]>(watch.map((w) => `appr:${w.address}`), LOOKBACK),
    manualContracts(dappId),
  ]);
  const pools = new Map<string, ContractCandidate>();
  for (const s of snaps.values()) {
    for (const h of s.holdings) {
      if (h.dappId !== dappId || !h.poolAddress || h.type === "loan") continue;
      const k = `${h.chain}:${h.poolAddress}`;
      const c = pools.get(k) ?? { chain: h.chain, address: h.poolAddress, why: "", valueUsd: 0 };
      c.valueUsd += h.valueUsd;
      pools.set(k, c);
    }
  }
  const spenders = new Map<string, { chain: string; address: string; n: number }>();
  for (const events of appr.values()) {
    for (const e of events) {
      if (e.dappId !== dappId) continue;
      const k = `${e.chain}:${e.spender}`;
      const c = spenders.get(k) ?? { chain: e.chain, address: e.spender, n: 0 };
      c.n++;
      spenders.set(k, c);
    }
  }
  const all: ContractCandidate[] = [
    ...manual.map((m) => ({ ...m, why: m.why || "added by hand" })),
    ...[...pools.values()].sort((a, b) => b.valueUsd - a.valueUsd).map((c) => ({ ...c, why: `holds ${usd(c.valueUsd)} of watched positions` })),
    ...[...spenders.values()].sort((a, b) => b.n - a.n).map((c) => ({ chain: c.chain, address: c.address, valueUsd: 0, why: `approved as a spender ${c.n} time${c.n > 1 ? "s" : ""}` })),
  ];
  const seen = new Set<string>();
  return all.filter((c) => {
    const k = `${c.chain}:${c.address}`;
    if (seen.has(k) || !supportsChain(c.chain)) return false;
    seen.add(k);
    return true;
  }).slice(0, MAX_CONTRACTS);
}

/** The app's display name from cached scans or approvals (apps reached only through approvals aren't on the map). */
export async function nameOf(dappId: string): Promise<string> {
  const watch = await watchlist();
  const [snaps, appr] = await Promise.all([
    cacheGetMany<WalletSnapshot>(watch.map((w) => `snap:${w.address}`), LOOKBACK),
    cacheGetMany<ApprovalEvent[]>(watch.map((w) => `appr:${w.address}`), LOOKBACK),
  ]);
  for (const s of snaps.values()) for (const h of s.holdings) if (h.dappId === dappId && h.dappName) return h.dappName;
  for (const list of appr.values()) for (const e of list) if (e.dappId === dappId && e.dappName) return e.dappName;
  return dappId;
}

export async function assessApp(dappId: string, dappName: string): Promise<ProtocolSecurity> {
  if (isSample()) {
    return sampleSecurity(dappId) ?? { dappId, dappName, llama: null, hacks: [], contracts: [], risk: null, label: "unknown", partial: true, factors: [], checkedAt: new Date().toISOString(), sample: true };
  }
  const [cands, proto, hacks] = await Promise.all([candidates(dappId), findProtocol(dappName), llamaHacks()]);
  const contracts: ContractCheck[] = [];
  for (let i = 0; i < cands.length; i += 2) contracts.push(...(await Promise.all(cands.slice(i, i + 2).map(checkContract))));
  const past = hacks
    .filter((h) => (proto && h.defillamaId && String(h.defillamaId) === String(proto.id)) || sameProtocol(h.name, dappName))
    .sort((a, b) => b.date - a.date)
    .map((h) => ({ name: h.name, date: new Date(h.date * 1000).toISOString(), amountUsd: h.amount ?? null, technique: h.technique ?? null }));
  const audits = proto?.audits === undefined || proto?.audits === null ? null : Number(proto.audits);
  const llama = proto ? {
    id: proto.id, name: proto.name, audits: audits !== null && Number.isFinite(audits) ? audits : null, auditLinks: (proto.audit_links ?? []).slice(0, 5),
    listedAt: proto.listedAt ? new Date(proto.listedAt * 1000).toISOString() : null, forkedFrom: proto.forkedFrom ?? [], category: proto.category ?? null,
  } : null;
  const result: ProtocolSecurity = { dappId, dappName, llama, hacks: past, contracts, ...grade({ contracts, llama, hacks: past }), checkedAt: new Date().toISOString() };
  await docPut("security", dappId, result);
  return result;
}
