import { describe, expect, it } from "vitest";
import { sampleSnapshot, sampleWatch } from "@/lib/radar/sample";
import { sampleSecurityAll } from "@/lib/security/sample";
import { buildReport, summaryPost } from "./report";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const watch = sampleWatch();
const snaps = new Map(watch.map((w) => [w.address, sampleSnapshot(w.address)]));
const base = { watch, snaps, alerts: [], security: sampleSecurityAll(), hacks: [], now: NOW };

describe("contagion report", () => {
  it("numbers treasuries instead of naming them, unless asked", () => {
    const anon = buildReport({ ...base, anonymise: true });
    const named = buildReport({ ...base, anonymise: false });
    const orgs = new Set(watch.map((w) => w.org));
    const text = JSON.stringify(anon);
    for (const o of orgs) expect(text).not.toContain(o);
    expect(anon.apps[0].topShare?.org).toMatch(/^Treasury \d+$/);
    expect(orgs.has(named.apps[0].topShare!.org)).toBe(true);
  });
  it("adds up the map and finds the shared apps", () => {
    const r = buildReport({ ...base, anonymise: true });
    expect(r.totals.inAppsUsd).toBeCloseTo(r.apps.reduce((n, a) => n + a.valueUsd, 0));
    expect(r.apps[0].dappName).toBe("Meridian Lend");
    expect(r.hotspots.every((h) => h.orgs >= 3)).toBe(true);
    expect(r.concentration.over20).toBeGreaterThan(0);
    expect(r.control.key).toBe(1);
  });
  it("reports hacks touching watched apps and open incidents", () => {
    const r = buildReport({
      ...base, anonymise: true,
      hacks: [{ date: NOW / 1000 - 86400, name: "Meridian Lend", amount: 4e6 }, { date: NOW / 1000 - 40 * 86400, name: "Old", amount: 1e6 }],
      alerts: [{ id: "a", dappId: "meridian-lend", dappName: "Meridian Lend", tokenId: null, symbol: null, status: "confirmed", source: "DefiLlama hack list", reason: "", createdAt: new Date(NOW - 3600_000).toISOString(), updatedAt: "", spark: [], ethSpark: [], confirmation: null }],
    });
    expect(r.hacks.total).toBe(1);
    expect(r.hacks.touchingWatched[0].name).toBe("Meridian Lend");
    expect(r.incidents[0].orgs).toBeGreaterThan(0);
    expect(r.apps[0].incident).toBe("confirmed");
  });
  it("writes a share post from its own numbers", () => {
    const post = summaryPost(buildReport({ ...base, anonymise: true }), "https://example.org/r/1");
    expect(post).toContain("treasuries");
    expect(post).toContain("single key");
    expect(post).toContain("Built on the Zerion API. https://example.org/r/1");
  });
});
