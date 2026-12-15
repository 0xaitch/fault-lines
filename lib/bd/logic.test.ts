import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Alert } from "@/lib/detect/types";
import { classify, incidentProgress, nudgesFor, type ZTx } from "./logic";
import type { Lead } from "./types";
import { freshTimestamp, pickWallets, verifySignature } from "./webhook";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86400_000).toISOString();
const lead = (over: Partial<Lead> = {}): Lead => ({
  id: "11111111-1111-1111-1111-111111111111", kind: "org", name: "Gnosis DAO", dappId: "morpho", dappName: "Morpho", alertId: null,
  wallets: ["0x" + "a".repeat(40)], exposedUsd: 1e6, stage: "new", contact: "", message: "", createdAt: iso(1), updatedAt: iso(1),
  contactedAt: null, followUpAt: null, events: [], dismissed: [], activityCheckedAt: null, ...over,
});
const tx = (operation_type: string, over: Partial<ZTx["attributes"]> = {}, dapp?: string): ZTx => ({
  attributes: { operation_type, hash: "0xabc", mined_at: iso(0), ...over },
  relationships: { chain: { data: { id: "ethereum" } }, dapp: dapp ? { data: { id: dapp } } : undefined },
});

describe("classify", () => {
  const l = lead();
  it("spots a revoke (approval set to zero)", () => {
    const a = classify(tx("approve", { approvals: [{ fungible_info: { symbol: "USDC" }, quantity: { numeric: "0" } }] }), l);
    expect(a?.kind).toBe("revoke");
    expect(a?.text).toBe("revoked USDC approval");
    expect(classify(tx("approve", { approvals: [{ fungible_info: { symbol: "USDC" }, quantity: { numeric: "5" } }] }), l)).toBeNull();
  });
  it("spots a withdrawal from the lead's app, with its value", () => {
    const a = classify(tx("withdraw", { transfers: [{ direction: "in", value: 2_500_000, fungible_info: { symbol: "USDC" } }] }, "morpho"), l);
    expect(a?.text).toBe("withdrew $2.5M USDC from Morpho");
  });
  it("reads webhook-shaped relationships too", () => {
    const t: ZTx = { attributes: { operation_type: "deposit", hash: "0x1", mined_at: iso(0) }, relationships: { chain: { id: "base" }, dapp: { id: "morpho" } } };
    expect(classify(t, l)).toMatchObject({ kind: "app", chain: "base" });
  });
  it("flags large sends and ignores small ones, failures and rollbacks", () => {
    expect(classify(tx("send", { transfers: [{ direction: "out", value: 80_000, fungible_info: { symbol: "ETH" } }] }), l)?.kind).toBe("move-out");
    expect(classify(tx("send", { transfers: [{ direction: "out", value: 500 }] }), l)).toBeNull();
    expect(classify(tx("send", { transfers: [{ direction: "out", value: 60_000, fungible_info: { symbol: "WETH" } }, { direction: "out", value: 60_000, fungible_info: { symbol: "variableDebtWETH" } }] }), l)?.text).toBe("moved $60K WETH out of the wallet");
    expect(classify(tx("withdraw", { status: "failed" }, "morpho"), l)).toBeNull();
    expect(classify(tx("withdraw", { deleted: true }, "morpho"), l)).toBeNull();
  });
});

describe("nudges", () => {
  const alert = (over: Partial<Alert> = {}): Alert => ({ id: "a1", dappId: "morpho", dappName: "Morpho", tokenId: null, symbol: null, status: "confirmed", source: "DefiLlama hack list", reason: "", createdAt: iso(0), updatedAt: iso(0), spark: [], ethSpark: [], confirmation: null, ...over });
  it("puts an incident first, then on-chain activity", () => {
    const l = lead({ stage: "contacted", contactedAt: iso(2), events: [{ at: iso(1), type: "activity", text: "revoked USDC approval", tx: "0x9" }] });
    const n = nudgesFor(l, [alert()], NOW);
    expect(n.map((x) => x.kind)).toEqual(["incident", "acted"]);
  });
  it("doesn't re-nudge about the incident a lead was raised for, or after dismissal", () => {
    expect(nudgesFor(lead({ alertId: "a1" }), [alert()], NOW)).toEqual([]);
    expect(nudgesFor(lead({ dismissed: ["incident:a1"] }), [alert()], NOW)).toEqual([]);
  });
  it("asks for a follow-up after 3 quiet days, but not after a reply", () => {
    expect(nudgesFor(lead({ stage: "contacted", contactedAt: iso(4) }), [], NOW).map((x) => x.kind)).toEqual(["quiet"]);
    expect(nudgesFor(lead({ stage: "contacted", contactedAt: iso(2) }), [], NOW)).toEqual([]);
    expect(nudgesFor(lead({ stage: "contacted", contactedAt: iso(4), events: [{ at: iso(3), type: "reply", text: "thanks" }] }), [], NOW)).toEqual([]);
  });
  it("reminds on the follow-up date and about uncontacted leads; closed leads are quiet", () => {
    expect(nudgesFor(lead({ stage: "replied", followUpAt: iso(0.1) }), [], NOW).map((x) => x.kind)).toEqual(["due"]);
    expect(nudgesFor(lead({ createdAt: iso(3) }), [], NOW).map((x) => x.kind)).toEqual(["new"]);
    expect(nudgesFor(lead({ stage: "won", createdAt: iso(3) }), [alert()], NOW)).toEqual([]);
  });
  it("counts progress per incident", () => {
    const p = incidentProgress([lead({ alertId: "a1", contactedAt: iso(1), stage: "replied" }), lead({ alertId: "a1" }), lead()]);
    expect(p).toEqual({ a1: { leads: 2, contacted: 1, replied: 1, won: 0 } });
  });
});

describe("webhooks", () => {
  it("verifies Zerion's signature over timestamp and raw body", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const body = '{"data":{"attributes":{"address":"0xabc"}}}';
    const ts = "2026-12-15T12:00:00Z";
    const sig = createSign("RSA-SHA256").update(`${ts}\n${body}\n`).sign(privateKey, "base64");
    expect(verifySignature(body, ts, sig, pem)).toBe(true);
    expect(verifySignature(body + " ", ts, sig, pem)).toBe(false);
    expect(verifySignature(body, "2026-12-15T12:00:01Z", sig, pem)).toBe(false);
    expect(verifySignature(body, ts, "garbage", "not a key")).toBe(false);
  });
  it("refuses stale deliveries", () => {
    expect(freshTimestamp(iso(0), NOW)).toBe(true);
    expect(freshTimestamp(iso(1), NOW)).toBe(false);
  });
  it("watches the wallets of contacted leads, newest first, up to the plan's limit", () => {
    const w = (c: string) => "0x" + c.repeat(40);
    const leads = [
      lead({ stage: "new", wallets: [w("1")] }),
      lead({ stage: "contacted", updatedAt: iso(2), wallets: [w("2"), w("3")] }),
      lead({ stage: "replied", updatedAt: iso(1), wallets: [w("4"), w("2")] }),
      lead({ kind: "protocol", stage: "contacted", wallets: [w("5")] }),
    ];
    expect(pickWallets(leads, 3)).toEqual([w("4"), w("2"), w("3")]);
  });
});
