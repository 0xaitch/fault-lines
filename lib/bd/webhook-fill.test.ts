import { describe, expect, it } from "vitest";
import { fillWallets } from "./webhook";

describe("webhook wallet slots", () => {
  it("keeps lead wallets first, then fills with the largest treasuries", () => {
    const out = fillWallets(["0xlead"], [
      { address: "0xsmall", totalUsd: 10 },
      { address: "0xBIG", totalUsd: 1000 },
      { address: "0xlead", totalUsd: 5000 },
      { address: "0xmid", totalUsd: 100 },
    ], 3);
    expect(out).toEqual(["0xlead", "0xbig", "0xmid"]);
  });

  it("never exceeds the slot count", () => {
    expect(fillWallets(["a", "b", "c"], [{ address: "d", totalUsd: 1 }], 2)).toEqual(["a", "b"]);
  });
});
