/**
 * Pure functions over cached wallet snapshots: the exposure map (money per app across the
 * watchlist) and the drill (who is exposed to one app). No network; tested in exposure.test.ts.
 */
import type { Exposure, Holding, MapRow, PositionType, WalletSnapshot, WatchEntry } from "./types";

/** Debt is money owed, not money at risk: loans don't count toward exposure. */
const counts = (h: Holding) => h.dappId !== null && h.type !== "loan" && h.valueUsd > 0;

/**
 * What a wallet holds before its debts: its net total plus what it has borrowed. Shares are measured
 * against this, so a wallet that borrows against its deposits can't show apps adding up past 100%.
 */
export const grossUsd = (s: WalletSnapshot) => s.totalUsd + s.holdings.filter((h) => h.type === "loan").reduce((n, h) => n + Math.abs(h.valueUsd), 0);

interface OrgTotals { kind: WatchEntry["kind"]; total: number; wallets: string[] }

function orgTotals(watch: WatchEntry[], snaps: Map<string, WalletSnapshot>): Map<string, OrgTotals> {
  const out = new Map<string, OrgTotals>();
  for (const w of watch) {
    const s = snaps.get(w.address);
    const o = out.get(w.org) ?? { kind: w.kind, total: 0, wallets: [] };
    o.total += s ? grossUsd(s) : 0;
    o.wallets.push(w.address);
    out.set(w.org, o);
  }
  return out;
}

/** Watched money per app, largest first. */
export function buildMap(watch: WatchEntry[], snaps: Map<string, WalletSnapshot>): MapRow[] {
  const totals = orgTotals(watch, snaps);
  const byDapp = new Map<string, { name: string; value: number; wallets: Set<string>; chains: Set<string>; orgValue: Map<string, number> }>();
  for (const w of watch) {
    for (const h of snaps.get(w.address)?.holdings ?? []) {
      if (!counts(h)) continue;
      const d = byDapp.get(h.dappId!) ?? { name: h.dappName ?? h.dappId!, value: 0, wallets: new Set(), chains: new Set(), orgValue: new Map() };
      d.value += h.valueUsd;
      d.wallets.add(w.address);
      d.chains.add(h.chain);
      d.orgValue.set(w.org, (d.orgValue.get(w.org) ?? 0) + h.valueUsd);
      byDapp.set(h.dappId!, d);
    }
  }
  return [...byDapp.entries()]
    .map(([dappId, d]) => {
      let top: MapRow["top"] = null;
      for (const [org, v] of d.orgValue) {
        const total = totals.get(org)?.total ?? 0;
        const share = total > 0 ? Math.min(1, v / total) : 0;
        if (!top || share > top.share) top = { org, valueUsd: v, share };
      }
      return { dappId, dappName: d.name, valueUsd: d.value, wallets: d.wallets.size, orgs: d.orgValue.size, chains: [...d.chains].sort(), top };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);
}

/** Organisations with money in one app, largest share of their own money first. */
export function exposuresFor(dappId: string, watch: WatchEntry[], snaps: Map<string, WalletSnapshot>): Exposure[] {
  const totals = orgTotals(watch, snaps);
  const byOrg = new Map<string, Exposure>();
  for (const w of watch) {
    const hs = (snaps.get(w.address)?.holdings ?? []).filter((h) => h.dappId === dappId && counts(h));
    if (!hs.length) continue;
    const t = totals.get(w.org)!;
    const e = byOrg.get(w.org) ?? { org: w.org, kind: w.kind, wallets: [], exposedUsd: 0, orgTotalUsd: t.total, share: 0, types: [], positions: [] };
    e.wallets.push(w.address);
    e.exposedUsd += hs.reduce((n, h) => n + h.valueUsd, 0);
    e.positions.push(...hs);
    e.types = [...new Set([...e.types, ...hs.map((h) => h.type)])] as PositionType[];
    byOrg.set(w.org, e);
  }
  for (const e of byOrg.values()) e.share = e.orgTotalUsd > 0 ? Math.min(1, e.exposedUsd / e.orgTotalUsd) : 0;
  return [...byOrg.values()].sort((a, b) => b.share - a.share || b.exposedUsd - a.exposedUsd);
}
