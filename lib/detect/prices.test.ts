import { describe, expect, it } from "vitest";
import { fresh, llamaCoin, parseCharts } from "./prices";

describe("DefiLlama prices", () => {
  it("builds coin keys with DefiLlama's chain names", () => {
    expect(llamaCoin("ethereum", "0xABC")).toBe("ethereum:0xabc");
    expect(llamaCoin("binance-smart-chain", "0xabc")).toBe("bsc:0xabc");
  });

  it("parses, sorts and cleans chart points", () => {
    const m = parseCharts({
      coins: {
        "ethereum:0xAbC": { prices: [{ timestamp: 200, price: 2 }, { timestamp: 100, price: 1 }, { timestamp: 300, price: 0 }] },
        "ethereum:0xdead": { prices: [] },
      },
    });
    expect(m.get("ethereum:0xabc")).toEqual([{ t: 100, p: 1 }, { t: 200, p: 2 }]);
    expect(m.has("ethereum:0xdead")).toBe(false);
  });

  it("treats a series as fresh only if its last point is under 30 minutes old", () => {
    const now = 1_000_000_000_000;
    expect(fresh([{ t: now / 1000 - 600, p: 1 }], now)).toBe(true);
    expect(fresh([{ t: now / 1000 - 3600, p: 1 }], now)).toBe(false);
    expect(fresh(undefined, now)).toBe(false);
  });
});
