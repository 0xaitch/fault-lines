import { describe, expect, it } from "vitest";
import { controlRisk, grade, label, protocolOpener } from "./grade";
import { decodeAddressArray, wordToAddress, wordToNumber } from "./onchain";
import { sampleSecurity } from "./sample";
import type { ContractCheck, Control } from "./types";

const NOW = Date.parse("2026-12-15T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86400_000).toISOString();
const contract = (control: Control, upgrades: number[] | null = [], verified: boolean | null = true): ContractCheck => ({
  chain: "ethereum", address: "0x" + "1".repeat(40), name: "Pool", verified, proxyType: "eip1967", implementation: null, control,
  upgrades: upgrades === null ? null : upgrades.map((d) => ({ at: daysAgo(d), tx: "0x", implementation: null })), why: "test", valueUsd: 1e6,
});
const key: Control = { kind: "key", address: "0x" + "2".repeat(40), path: [] };
const gov: Control = { kind: "governance", address: null, path: [] };

describe("decoding call results", () => {
  it("reads an address from a storage word, and nothing from zero", () => {
    expect(wordToAddress("0x000000000000000000000000" + "ab".repeat(20))).toBe("0x" + "ab".repeat(20));
    expect(wordToAddress("0x" + "0".repeat(64))).toBeNull();
    expect(wordToAddress("0x" + "f".repeat(64))).toBeNull(); // 32 bytes of data: not an address
    expect(wordToAddress(null)).toBeNull();
  });
  it("reads numbers and address arrays", () => {
    expect(wordToNumber("0x" + "0".repeat(62) + "03")).toBe(3);
    const owners = "0x" + (32).toString(16).padStart(64, "0") + "2".padStart(64, "0") + ("aa".repeat(20)).padStart(64, "0") + ("bb".repeat(20)).padStart(64, "0");
    expect(decodeAddressArray(owners)).toEqual(["0x" + "aa".repeat(20), "0x" + "bb".repeat(20)]);
    expect(decodeAddressArray("0x1234")).toBeNull();
  });
});

describe("protocol risk", () => {
  it("ranks upgraders from a single key down to fixed code", () => {
    const small: Control = { kind: "multisig", address: null, threshold: 2, owners: 3, path: [] };
    const big: Control = { kind: "multisig", address: null, threshold: 5, owners: 9, path: [] };
    const slow: Control = { kind: "timelock", address: null, delaySec: 3 * 86400, path: [] };
    const fixed: Control = { kind: "fixed", address: null, path: [] };
    const r = [key, small, big, slow, fixed].map(controlRisk);
    expect([...r].sort((a, b) => b - a)).toEqual(r);
  });
  it("is high for a single key, fresh upgrade and recent hack, low for fixed audited code", () => {
    const bad = grade({ contracts: [contract(key, [5])], llama: { id: "1", name: "X", audits: 0, auditLinks: [], listedAt: daysAgo(60), forkedFrom: [], category: null }, hacks: [{ name: "X", date: daysAgo(100), amountUsd: 1e6, technique: null }] }, NOW);
    expect(bad.risk).toBe(95); // all but the 5 points for unverified code
    expect(bad.label).toBe("high");
    const good = grade({ contracts: [contract({ kind: "fixed", address: null, path: [] })], llama: { id: "1", name: "X", audits: 3, auditLinks: [], listedAt: daysAgo(2000), forkedFrom: [], category: null }, hacks: [] }, NOW);
    expect(good.risk).toBeLessThan(10);
    expect(good.label).toBe("low");
  });
  it("leaves out what couldn't be measured instead of guessing", () => {
    const g = grade({ contracts: [contract(gov, null, null)], llama: null, hacks: [] }, NOW);
    expect(g.factors.filter((f) => f.points === null).map((f) => f.key)).toEqual(["code", "upgrades", "audits", "age"]);
    expect(g.risk).toBe(Math.round((35 * 0.2) / 55 * 100));
    expect(grade({ contracts: [], llama: null, hacks: [] }, NOW).risk).toBeNull();
  });
  it("labels by thresholds", () => {
    expect([label(null), label(10), label(30), label(55)]).toEqual(["unknown", "low", "medium", "high"]);
  });
});

describe("protocol opener", () => {
  it("leads with a single-key upgrader and the watched money", () => {
    const s = sampleSecurity("meridian-lend")!;
    const msg = protocolOpener(s, { valueUsd: 13.4e6, orgs: 6 });
    expect(msg).toContain("single key");
    expect(msg).toContain("$13.4M");
    expect(msg).toContain("6 organisations");
  });
  it("falls back to a recent upgrade, then a past hack", () => {
    const lumen = sampleSecurity("lumen-restake")!;
    expect(protocolOpener(lumen, { valueUsd: 0, orgs: 0 })).toContain("was upgraded");
    const aster = sampleSecurity("aster-perps")!;
    expect(protocolOpener({ ...aster, contracts: [] }, { valueUsd: 0, orgs: 0 })).toContain("was hit before");
  });
});
