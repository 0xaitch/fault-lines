import { describe, expect, it } from "vitest";
import { toApprovals, toHolding } from "./client";

const USDC = {
  id: "usd-coin", name: "USD Coin", symbol: "USDC",
  implementations: [
    { chain_id: "ethereum", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
    { chain_id: "base", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
  ],
};

describe("toHolding", () => {
  it("flattens a position and picks the token address on the position's chain", () => {
    const hold = toHolding({
      id: "p1",
      attributes: { name: "USD Coin", position_type: "deposit", value: 5_100_000, price: 1, quantity: { float: 5_100_000 }, fungible_info: USDC, application_metadata: { name: "Aave V3" } },
      relationships: { chain: { data: { id: "base" } }, dapp: { data: { id: "aave-v3" } } },
    });
    expect(hold).toMatchObject({ dappId: "aave-v3", dappName: "Aave V3", chain: "base", type: "deposit", tokenAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", decimals: 6, valueUsd: 5_100_000 });
  });
  it("treats a position with no app as a plain wallet token", () => {
    const hold = toHolding({
      id: "p2",
      attributes: { name: "USD Coin", position_type: null, value: null, price: null, quantity: { float: 1 }, fungible_info: USDC },
      relationships: { chain: { data: { id: "ethereum" } } },
    });
    expect(hold).toMatchObject({ dappId: null, type: "wallet", valueUsd: 0, price: 0 });
  });
});

describe("toApprovals", () => {
  const tx = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    attributes: {
      operation_type: "approve", hash: "0xhash", mined_at: "2026-06-01T10:00:00Z", status: "confirmed",
      approvals: [{ fungible_info: USDC, act_id: "a1" }],
      acts: [{ id: "a1", type: "approve", counterparty_address: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2" }],
      application_metadata: { name: "Aave V3" },
      ...over,
    },
    relationships: { chain: { data: { id: "ethereum" } }, dapp: { data: { id: "aave-v3" } } },
  });

  it("reads token, spender and app from a decoded approval", () => {
    expect(toApprovals([tx()])).toEqual([{
      chain: "ethereum", txHash: "0xhash", minedAt: "2026-06-01T10:00:00Z", dappId: "aave-v3", dappName: "Aave V3",
      tokenAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", fungibleId: "usd-coin", symbol: "USDC", decimals: 6,
      spender: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
    }]);
  });
  it("skips failed transactions, NFT approvals and approvals with no spender", () => {
    expect(toApprovals([tx({ status: "failed" })])).toEqual([]);
    expect(toApprovals([tx({ approvals: [{ fungible_info: null, act_id: "a1" }] })])).toEqual([]);
    expect(toApprovals([tx({ acts: [{ id: "a1", type: "approve" }] })])).toEqual([]);
  });
  it("uses the only approve act when approvals carry no act id", () => {
    expect(toApprovals([tx({ approvals: [{ fungible_info: USDC }] })])).toHaveLength(1);
  });
});

describe("dailyWindow", () => {
  it("recognises Zerion's daily cap on app positions, not the per-second limit", async () => {
    const { dailyWindow } = await import("./client");
    expect(dailyWindow(new Headers({ "ratelimit-limit": "75 75;w=86400" }))).toEqual({ limit: 75, seconds: 86400 });
    expect(dailyWindow(new Headers({ "ratelimit-limit": "1 1;w=1" }))).toBeNull();
    expect(dailyWindow(new Headers())).toBeNull();
  });
});
