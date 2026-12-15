import { describe, expect, it } from "vitest";
import { orgName, ownersFromAdapter } from "./defillama";

const A = "0xC53CCed6332D06972A7eaEDc64FDF6d4aF5220b8";
const B = "0x75eFa088E34DA03966a5D2b84fA16C77fF25Adfa";
const TOKEN = "0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8";

describe("ownersFromAdapter", () => {
  it("resolves owners given as a constant array", () => {
    const src = `const OWNERS = [\n  "${A}", // main\n  "${B}",\n]\nmodule.exports = treasuryExports({ ethereum: { owners: OWNERS, tokens: ["${TOKEN}"] } })`;
    expect(ownersFromAdapter(src)).toEqual([A.toLowerCase(), B.toLowerCase()]);
  });
  it("reads inline owners and constants inside them, never token lists", () => {
    const src = `const treasury = "${A}";\nmodule.exports = treasuryExports({ ethereum: { owners: [treasury, "${B}"], ownTokens: ["${TOKEN}"] } })`;
    expect(ownersFromAdapter(src).sort()).toEqual([A.toLowerCase(), B.toLowerCase()].sort());
  });
  it("ignores addresses in comments", () => {
    expect(ownersFromAdapter(`// owners: ["${A}"]\nconst x = 1`)).toEqual([]);
  });
});

describe("orgName", () => {
  it("turns a file name into an organisation name", () => {
    expect(orgName("badger-dao.js")).toBe("Badger Dao");
    expect(orgName("EthStrategy.js")).toBe("EthStrategy");
  });
});
