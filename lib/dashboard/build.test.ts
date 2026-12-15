import { describe, expect, it } from "vitest";
import type { MapRow, WalletSnapshot } from "../radar/types";
import type { ProtocolSecurity } from "../security/types";
import { buildDashboard, riskLabel, type DashInput } from "./build";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const row = (dappId: string, valueUsd: number): MapRow => ({ dappId, dappName: dappId, valueUsd, wallets: 1, orgs: 1, chains: ["ethereum"], top: null });
const sec = (dappId: string, risk: number | null, contracts = 1): ProtocolSecurity => ({
  dappId, dappName: dappId, llama: null, hacks: [], risk, label: riskLabel(risk), partial: contracts === 0, factors: [], checkedAt: new Date(NOW).toISOString(),
  contracts: Array.from({ length: contracts }, () => ({ chain: "ethereum", address: "0x1", name: null, verified: true, proxyType: null, implementation: null, control: { kind: "multisig", address: null, path: [] }, upgrades: [], why: "", valueUsd: 100 })),
});
const snap = (address: string, hours: number, chain = "ethereum"): WalletSnapshot => ({
  address, fetchedAt: new Date(NOW - hours * 3600_000).toISOString(), totalUsd: 1000,
  holdings: [{ dappId: "a", dappName: "a", chain, type: "deposit", name: "", symbol: "X", fungibleId: "x", tokenAddress: null, decimals: 18, quantity: 1, price: 1, valueUsd: 600 }],
});
const base = (over: Partial<DashInput> = {}): DashInput => ({
  now: NOW, rows: [row("a", 600), row("b", 300), row("c", 100)], snaps: [snap("0x1", 1), snap("0x2", 30, "base")], wallets: 4, orgs: 2,
  security: [sec("a", 20), sec("b", 80, 0)], alerts: [], checks: [], tokens: [], leads: null, quota: null, ...over,
});

describe("buildDashboard", () => {
  it("weights risk by money and only counts rated apps", () => {
    const d = buildDashboard(base());
    expect(d.risk.score).toBe(Math.round((20 * 600 + 80 * 300) / 900));
    expect(d.risk.label).toBe("medium");
    expect(d.byRisk).toEqual({ high: 300, medium: 0, low: 600, none: 100 });
  });
  it("has no score when nothing is rated, instead of calling it safe", () => {
    const d = buildDashboard(base({ security: [] }));
    expect(d.risk).toMatchObject({ score: null, label: "unknown" });
    expect(d.byRisk.none).toBe(1000);
  });
  it("separates measured money from estimates and reports coverage", () => {
    const cov = Object.fromEntries(buildDashboard(base()).coverage.map((c) => [c.key, c.value]));
    expect(cov).toMatchObject({ scanned: 50, rated: 90, measured: 60, fresh: 50 });
  });
  it("sums money by chain and keeps the pipeline locked without leads", () => {
    const d = buildDashboard(base());
    expect(d.chains).toEqual([{ chain: "ethereum", valueUsd: 600 }, { chain: "base", valueUsd: 600 }]);
    expect(d.pipeline).toBeNull();
    expect(d.control).toEqual([{ kind: "multisig", valueUsd: 100, contracts: 1 }]);
  });
});
