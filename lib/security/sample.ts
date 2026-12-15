/** Sample mode for the security layer: invented findings for the invented sample apps. Nothing here is real. */
import { grade } from "./grade";
import type { ContractCheck, ProtocolSecurity } from "./types";

const addr = (n: number) => `0x5a3e${n.toString(16).padStart(36, "0")}`;
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();
const c = (n: number, name: string, control: ContractCheck["control"], upgrades: number[], valueUsd: number): ContractCheck => ({
  chain: "ethereum", address: addr(n), name, verified: true, proxyType: control.kind === "fixed" ? null : "eip1967", implementation: control.kind === "fixed" ? null : addr(n + 50),
  control, upgrades: upgrades.map((d, i) => ({ at: daysAgo(d), tx: `0x${"cd".repeat(31)}${i.toString(16).padStart(2, "0")}`, implementation: addr(n + 50 + i) })),
  why: valueUsd ? "holds positions of watched wallets" : "approved as a spender", valueUsd,
});

const SAMPLE: Record<string, Omit<ProtocolSecurity, "risk" | "label" | "partial" | "factors" | "checkedAt">> = {
  "meridian-lend": {
    dappId: "meridian-lend", dappName: "Meridian Lend", llama: { id: "s1", name: "Meridian Lend", audits: 1, auditLinks: [], listedAt: daysAgo(150), forkedFrom: ["Aave V2"], category: "Lending" }, hacks: [],
    contracts: [c(7001, "LendingPool", { kind: "key", address: addr(7100), path: ["proxy admin", "key 0x5a3e…7100"] }, [12, 80], 13.4e6)],
  },
  "aster-perps": {
    dappId: "aster-perps", dappName: "Aster Perps", llama: { id: "s2", name: "Aster Perps", audits: 2, auditLinks: [], listedAt: daysAgo(700), forkedFrom: [], category: "Derivatives" },
    hacks: [{ name: "Aster Perps", date: daysAgo(500), amountUsd: 2.1e6, technique: "Oracle manipulation" }],
    contracts: [c(7002, "Vault", { kind: "multisig", address: addr(7200), threshold: 2, owners: 3, path: ["proxy admin", "Safe, 2 of 3"] }, [200], 3.3e6)],
  },
  "quartz-bridge": {
    dappId: "quartz-bridge", dappName: "Quartz Bridge", llama: { id: "s3", name: "Quartz Bridge", audits: 3, auditLinks: [], listedAt: daysAgo(1100), forkedFrom: [], category: "Bridge" }, hacks: [],
    contracts: [c(7003, "BridgeVault", { kind: "timelock", address: addr(7300), delaySec: 2 * 86400, path: ["proxy admin", "timelock, 48h delay"] }, [400], 2.6e6)],
  },
  "fenwick-swap": {
    dappId: "fenwick-swap", dappName: "Fenwick Swap", llama: { id: "s4", name: "Fenwick Swap", audits: 3, auditLinks: [], listedAt: daysAgo(1500), forkedFrom: ["Uniswap V2"], category: "Dexs" }, hacks: [],
    contracts: [c(7004, "Router", { kind: "fixed", address: null, path: ["no standard proxy: the code can't be swapped"] }, [], 0)],
  },
  "lumen-restake": {
    dappId: "lumen-restake", dappName: "Lumen Restake", llama: { id: "s5", name: "Lumen Restake", audits: 1, auditLinks: [], listedAt: daysAgo(300), forkedFrom: [], category: "Restaking" }, hacks: [],
    contracts: [c(7005, "StakeManager", { kind: "governance", address: addr(7500), path: ["proxy admin", "governor"] }, [25], 3.4e6)],
  },
};

export function sampleSecurity(dappId: string): ProtocolSecurity | null {
  const s = SAMPLE[dappId];
  return s ? { ...s, ...grade(s), checkedAt: new Date().toISOString(), sample: true } : null;
}
export const sampleSecurityAll = () => Object.keys(SAMPLE).map((id) => sampleSecurity(id)!);
