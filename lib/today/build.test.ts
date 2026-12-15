import { describe, expect, it } from "vitest";
import type { Alert, Check } from "../detect/types";
import type { Nudge } from "../bd/types";
import type { MapRow } from "../radar/types";
import type { ProtocolSecurity } from "../security/types";
import { buildToday, type TodayInput } from "./build";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();

const row = (dappId: string, dappName: string, valueUsd: number, top: MapRow["top"] = null): MapRow => ({ dappId, dappName, valueUsd, wallets: 2, orgs: 2, chains: ["ethereum"], top });
const alert = (dappId: string, status: Alert["status"], hoursAgo: number): Alert => ({
  id: `a-${dappId}`, dappId, dappName: dappId, tokenId: null, symbol: null, status, source: "price check", reason: "Dropped 20% while ETH held",
  createdAt: ago(hoursAgo), updatedAt: ago(hoursAgo), spark: [], ethSpark: [], confirmation: null,
});
const sec = (dappId: string, label: ProtocolSecurity["label"], risk: number, key = false): ProtocolSecurity => ({
  dappId, dappName: dappId, llama: null, hacks: [], risk, label, partial: false, factors: [], checkedAt: ago(5),
  contracts: key ? [{ chain: "ethereum", address: "0x1", name: "Pool", verified: true, control: { kind: "key", address: "0x2", path: [] }, upgrades: [], why: "" } as unknown as ProtocolSecurity["contracts"][number]] : [],
});
const nudge = (leadId: string, kind: Nudge["kind"]): Nudge => ({ key: `${kind}:1`, leadId, leadName: `Lead ${leadId}`, kind, text: "something", at: ago(2), priority: 0 });

const base = (over: Partial<TodayInput> = {}): TodayInput => ({
  now: NOW, rows: [row("aave", "Aave", 5e6), row("curve", "Curve", 2e5)], alerts: [], checks: [], hacks: [], security: [], nudges: [], leads: [],
  wallets: 10, scanned: 10, tokens: 2, lastRunAt: ago(0.5), intervalMinutes: 60, ...over,
});

describe("buildToday", () => {
  it("puts an open incident above everything else", () => {
    const t = buildToday(base({ alerts: [alert("aave", "suspected", 1)], nudges: [nudge("l1", "acted")], security: [sec("curve", "high", 70)] }));
    expect(t.items[0]).toMatchObject({ kind: "incident", tone: "crit", href: "/drill/aave?mode=incident" });
    expect(t.items.map((i) => i.kind)).toEqual(["incident", "followup", "risk"]);
    expect(t.counts.incidents).toBe(1);
  });

  it("ignores dismissed and week-old alerts", () => {
    const t = buildToday(base({ alerts: [alert("aave", "dismissed", 1), alert("curve", "suspected", 24 * 8)] }));
    expect(t.items).toHaveLength(0);
  });

  it("raises a recent hack on a map app only once, and not when it already has an alert", () => {
    const hack = { date: (NOW - 3600_000) / 1000, name: "Curve", amount: 1e6 };
    expect(buildToday(base({ hacks: [hack] })).items[0]).toMatchObject({ kind: "hack", title: "Curve" });
    expect(buildToday(base({ hacks: [hack], alerts: [alert("curve", "confirmed", 1)] })).items.filter((i) => i.kind === "hack")).toHaveLength(0);
  });

  it("folds several not-yet-contacted leads into one line", () => {
    const t = buildToday(base({ nudges: [nudge("a", "new"), nudge("b", "new"), nudge("c", "new"), nudge("d", "due")] }));
    expect(t.items.map((i) => i.title)).toEqual(["Lead d", "3 leads waiting for a first message"]);
    expect(t.items[0].dismiss).toEqual({ leadId: "d", key: "due:1" });
    expect(t.counts.followups).toBe(1);
  });

  it("flags single-key control instead of also listing it as high risk, and skips apps with no watched money", () => {
    const t = buildToday(base({ security: [sec("aave", "high", 80, true), sec("ghost", "high", 90)] }));
    expect(t.items.map((i) => i.kind)).toEqual(["control"]);
  });

  it("surfaces a treasury with half its money in a risky app", () => {
    const t = buildToday(base({ rows: [row("aave", "Aave", 5e6, { org: "Big DAO", valueUsd: 4e6, share: 0.8 })], security: [sec("aave", "medium", 40)] }));
    expect(t.items[0]).toMatchObject({ kind: "concentration", title: "Big DAO keeps 80% of its money in Aave" });
  });

  it("keeps chores apart and notes a locked pipeline", () => {
    const t = buildToday(base({ nudges: null, leads: null, scanned: 7, lastRunAt: ago(10), checks: [] as Check[] }));
    expect(t.items).toHaveLength(0);
    expect(t.pipelineLocked).toBe(true);
    expect(t.upkeep.map((u) => u.id)).toEqual(["token", "scan", "detect", "security"]);
  });
});
