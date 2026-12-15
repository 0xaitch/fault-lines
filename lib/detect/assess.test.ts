import { describe, expect, it } from "vitest";
import { assess, changeOver, inEth, priceAgo, spark } from "./assess";
import { baseName, matchHack, sameProtocol } from "./confirm";
import { sampleChart } from "./sample";
import type { ChartPoint } from "./types";

/** 289 five-minute points; the last `tail` minutes multiplied by `factor`. */
const line = (base: number, tail = 0, factor = 1): ChartPoint[] =>
  Array.from({ length: 289 }, (_, i) => ({ t: 1_000_000 + i * 300, p: (288 - i) * 5 < tail ? base * factor : base }));

describe("price helpers", () => {
  it("finds the price an hour back and the change since", () => {
    const pts = line(10, 30, 0.5);
    expect(priceAgo(pts, 60)).toBe(10);
    expect(changeOver(pts, 60)).toBeCloseTo(-0.5);
    expect(priceAgo(pts.slice(-5), 60)).toBeNull();
  });
  it("divides by ETH at the nearest earlier point", () => {
    const r = inEth([{ t: 10, p: 3000 }, { t: 20, p: 2900 }], [{ t: 5, p: 3000 }, { t: 15, p: 2900 }]);
    expect(r.map((x) => x.p)).toEqual([1, 1]);
  });
  it("thins a sparkline to at most max points, keeping the last", () => {
    const s = spark(line(1, 10, 2), 6, 20);
    expect(s.length).toBeLessThanOrEqual(21);
    expect(s.at(-1)).toBe(2);
  });
});

describe("assess", () => {
  const eth = line(3000);
  it("flags a crash that ETH doesn't share", () => {
    expect(assess("X", "price", line(2, 30, 0.6), eth).level).toBe("suspected");
  });
  it("doesn't flag a market-wide dump", () => {
    expect(assess("X", "price", line(2, 30, 0.7), line(3000, 30, 0.75)).level).toBe("ok");
  });
  it("puts a smaller drop on watch", () => {
    expect(assess("X", "price", line(2, 30, 0.86), eth).level).toBe("watch");
  });
  it("flags a new depeg but not an old one", () => {
    expect(assess("mUSD", "peg-usd", line(1, 30, 0.9), eth).level).toBe("suspected");
    expect(assess("mUSD", "peg-usd", line(0.9), eth).level).toBe("watch"); // off peg all day: known, not new
    expect(assess("mUSD", "peg-usd", line(0.999), eth).level).toBe("ok");
  });
  it("measures an ETH peg in ETH", () => {
    expect(assess("qETH", "peg-eth", line(2985), eth).level).toBe("ok");
    expect(assess("qETH", "peg-eth", line(3000, 30, 0.9), eth).level).toBe("suspected");
  });
  it("reads the sample series as intended", () => {
    const e = sampleChart("eth");
    expect(assess("MRD", "price", sampleChart("sample-mrd"), e).level).toBe("suspected");
    expect(assess("mUSDC", "peg-usd", sampleChart("sample-musdc"), e).level).toBe("suspected");
    expect(assess("AST", "price", sampleChart("sample-ast"), e).level).toBe("ok");
    expect(assess("LMN", "price", sampleChart("sample-lmn"), e).level).toBe("ok");
    expect(assess("qETH", "peg-eth", sampleChart("sample-qeth"), e).level).toBe("ok");
  });
});

describe("matching the hack list", () => {
  it("compares names without versions and filler", () => {
    expect(baseName("Aave V3")).toBe("aave");
    expect(sameProtocol("Hylo Protocol", "Hylo")).toBe(true);
    expect(sameProtocol("Morpho Blue", "Morpho")).toBe(true);
    expect(sameProtocol("Uniswap", "Unicly")).toBe(false);
    expect(sameProtocol("DX", "DX")).toBe(false);
    expect(sameProtocol("Aave V3", "Aave V4")).toBe(false);
    expect(sameProtocol("Aave V3", "AAVE")).toBe(true);
  });
  it("matches within the window, preferring the DefiLlama id", () => {
    const day = 86400;
    const hacks = [{ date: 100 * day, name: "Meridian Finance" }, { date: 101 * day, name: "Other", defillamaId: "42" }];
    expect(matchHack(hacks, { name: "Meridian" }, 101 * day * 1000)?.name).toBe("Meridian Finance");
    expect(matchHack(hacks, { name: "Meridian" }, 110 * day * 1000)).toBeNull();
    expect(matchHack(hacks, { name: "Renamed", llamaId: "42" }, 101 * day * 1000)?.name).toBe("Other");
  });
});
