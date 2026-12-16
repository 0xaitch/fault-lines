import { describe, expect, it } from "vitest";
import { buildMap, exposuresFor, grossUsd } from "./exposure";
import { opener } from "./opener";
import { scoreExposure } from "./score";
import { latestPerSpender, walletFlags } from "./service";
import type { ApprovalEvent, CheckedApproval, Holding, WalletSnapshot, WatchEntry } from "./types";

const h = (dappId: string | null, valueUsd: number, type: Holding["type"] = "deposit"): Holding => ({
  dappId, dappName: dappId ? dappId.toUpperCase() : null, chain: "ethereum", type, name: "x", symbol: "USDC",
  fungibleId: "usdc", tokenAddress: "0xa0b8", decimals: 6, quantity: valueUsd, price: 1, valueUsd,
});
const w = (org: string, address: string): WatchEntry => ({ id: address, org, address, kind: "treasury", source: "test", createdAt: "" });
const snap = (address: string, totalUsd: number, holdings: Holding[]): WalletSnapshot => ({ address, fetchedAt: "2026-12-15T00:00:00Z", totalUsd, holdings });

const watch = [w("Alpha DAO", "0xa1"), w("Alpha DAO", "0xa2"), w("Beta", "0xb1")];
const snaps = new Map([
  ["0xa1", snap("0xa1", 1_000_000, [h("lend", 300_000), h("lend", 50_000, "loan"), h("swap", 100_000)])],
  ["0xa2", snap("0xa2", 1_000_000, [h("lend", 100_000)])],
  ["0xb1", snap("0xb1", 400_000, [h("lend", 200_000)])],
]);

describe("exposure map", () => {
  it("adds up money per app across wallets and leaves loans out", () => {
    const rows = buildMap(watch, snaps);
    expect(rows[0]).toMatchObject({ dappId: "lend", valueUsd: 600_000, wallets: 3, orgs: 2 });
    expect(rows[1]).toMatchObject({ dappId: "swap", valueUsd: 100_000 });
  });
  it("names the org with the largest share of its own money in the app", () => {
    const lend = buildMap(watch, snaps)[0];
    // Beta: 200K of 400K = 50%; Alpha: 400K of 2M = 20%
    expect(lend.top).toMatchObject({ org: "Beta", share: 0.5 });
  });
  it("skips wallets that haven't been scanned", () => {
    expect(buildMap([...watch, w("Gamma", "0xc1")], snaps)[0].orgs).toBe(2);
  });
});

describe("borrowing", () => {
  it("measures shares against holdings before debts, so they can't add past 100%", () => {
    // net 147K, but 255K deposited across two apps against 108K borrowed
    const lev = snap("0xl1", 147_000, [h("a", 155_000), h("b", 100_000), h("a", 60_000, "loan"), h("b", 48_000, "loan")]);
    expect(grossUsd(lev)).toBe(255_000);
    const one = new Map([["0xl1", lev]]);
    const shares = ["a", "b"].map((id) => exposuresFor(id, [w("Lev", "0xl1")], one)[0].share);
    expect(shares[0] + shares[1]).toBeCloseTo(1);
    expect(shares[0]).toBeCloseTo(155 / 255);
  });
});

describe("drill", () => {
  it("groups exposed wallets by org and ranks by share of their money", () => {
    const ex = exposuresFor("lend", watch, snaps);
    expect(ex.map((e) => e.org)).toEqual(["Beta", "Alpha DAO"]);
    // Alpha holds 2M net plus 50K borrowed: shares are measured against the 2.05M it holds before debts
    expect(ex[1]).toMatchObject({ exposedUsd: 400_000, orgTotalUsd: 2_050_000, wallets: ["0xa1", "0xa2"] });
    expect(ex[1].share).toBeCloseTo(400_000 / 2_050_000);
  });
  it("returns nobody for an app no one holds", () => {
    expect(exposuresFor("bridge", watch, snaps)).toEqual([]);
  });
});

const checked = (over: Partial<CheckedApproval>): CheckedApproval => ({
  chain: "ethereum", txHash: "0x1", minedAt: "2026-01-01T00:00:00Z", dappId: "lend", dappName: "LEND", tokenAddress: "0xa0b8",
  fungibleId: "usdc", symbol: "USDC", decimals: 6, spender: "0x5p", status: "live", unlimited: true, allowance: null, balance: 1e6, atRiskUsd: 1e6, ...over,
});

describe("score", () => {
  const ex = exposuresFor("lend", watch, snaps)[0]; // Beta, 50%, $200K
  it("leaves unmeasured factors out and scales the rest to 100", () => {
    const s = scoreExposure(ex, null);
    expect(s.parts.find((p) => p.factor === "security")!.weight).toBe(0);
    expect(s.parts.find((p) => p.factor === "approvals")!.weight).toBe(0);
    expect(s.parts.reduce((n, p) => n + p.weight, 0)).toBeCloseTo(100);
  });
  it("ranks a live drainable approval above none", () => {
    const none = scoreExposure(ex, []);
    const live = scoreExposure(ex, [checked({})]);
    expect(live.score).toBeGreaterThan(none.score);
    expect(live.atRiskUsd).toBe(1e6);
  });
  it("ignores revoked approvals", () => {
    expect(scoreExposure(ex, [checked({ status: "revoked", atRiskUsd: 0 })]).atRiskUsd).toBe(0);
  });
  it("keeps the score within 0-100", () => {
    const s = scoreExposure({ ...ex, share: 1, exposedUsd: 1e9, types: ["deposit"] }, [checked({ atRiskUsd: 1e9 })]);
    expect(s.score).toBeLessThanOrEqual(100);
  });
});

describe("opener", () => {
  const ex = exposuresFor("lend", watch, snaps)[0];
  it("leads with a live approval when there is one", () => {
    expect(opener(ex, "Meridian", [checked({})])).toMatch(/still has an unlimited USDC approval to Meridian/);
  });
  it("falls back to the exposure when nothing is live", () => {
    expect(opener(ex, "Meridian", [])).toMatch(/has about \$200K in Meridian, roughly 50%/);
  });
});

describe("approvals", () => {
  const ev = (minedAt: string, spender = "0xs"): ApprovalEvent => ({
    chain: "ethereum", txHash: minedAt, minedAt, dappId: "lend", dappName: "LEND", tokenAddress: "0xt", fungibleId: "t", symbol: "T", decimals: 18, spender,
  });
  it("keeps only the newest approval per token and spender", () => {
    const out = latestPerSpender([ev("2026-01-01T00:00:00Z"), ev("2026-03-01T00:00:00Z"), ev("2026-02-01T00:00:00Z", "0xother")]);
    expect(out.map((e) => e.txHash)).toEqual(["2026-03-01T00:00:00Z", "2026-02-01T00:00:00Z"]);
  });
});

describe("wallet flags", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  it("flags concentration, unlimited approvals and stale ones", () => {
    const apps = [{ dappId: "lend", dappName: "LEND", valueUsd: 410, share: 0.41, chains: ["ethereum"] }];
    const flags = walletFlags(1000, apps, [checked({}), checked({ dappId: "gone", minedAt: "2025-01-01T00:00:00Z", spender: "0xold" })], now);
    expect(flags.map((f) => f.level)).toEqual(["high", "high", "medium"]);
    expect(flags[0].text).toMatch(/41% of this wallet sits in one app, LEND/);
    expect(flags[2].text).toMatch(/1 live approval older than 200 days/);
  });
  it("says so when there's nothing to fix", () => {
    expect(walletFlags(1000, [], [], now)).toEqual([{ level: "info", text: "No concentration or open-approval issues found." }]);
  });
});
