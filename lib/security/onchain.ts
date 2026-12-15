/**
 * Who can upgrade a contract, read live from the chain (public RPC, read-only calls).
 * Proxy storage slots (EIP-1967, and the older ZeppelinOS ones USDC-style proxies use) give the
 * implementation and admin; the admin is then followed (ProxyAdmin → owner → …) until it is a plain
 * key, a Safe, a timelock or a governor. Decoders are pure and tested in grade.test.ts.
 */
import { ethCall, getCode, storageAt } from "@/lib/chain";
import { addressInfo, hasExplorer, upgradeHistory } from "./blockscout";
import type { ContractCandidate, ContractCheck, Control } from "./types";

const SLOT = {
  impl: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  admin: "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103",
  beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
  zosImpl: "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3",
  zosAdmin: "0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b",
};
const SEL = {
  getThreshold: "0xe75235b8", getOwners: "0xa0e67e2b", getMinDelay: "0xf27a0c92", delay: "0x6a42b8f8",
  votingDelay: "0x3932abb1", owner: "0x8da5cb5b", admin: "0xf851a440",
  kernel: "0xd4aae0c4",             // kernel(): an Aragon DAO app
  addressesProvider: "0x0542975c", // ADDRESSES_PROVIDER(): Aave-style proxies keep their admin here, not in a slot
};
/** Proxy kinds whose code can't be swapped (clones point at fixed code; a Safe's proxy only changes by its owners' vote). */
const NOT_UPGRADEABLE = new Set(["eip1167", "clone_with_immutable_arguments", "master_copy", "eip7702", "eip930"]);

const ZERO = /^0x0*$/;
/** An address stored right-aligned in a 32-byte word; null for zero or anything that isn't one. */
export function wordToAddress(word: string | null): string | null {
  if (!word || ZERO.test(word)) return null;
  const hex = word.replace(/^0x/, "").padStart(64, "0");
  if (!/^0{24}/.test(hex.slice(0, 24))) return null; // more than 20 bytes: not an address
  const a = `0x${hex.slice(-40)}`;
  return ZERO.test(a) ? null : a.toLowerCase();
}
export function wordToNumber(word: string | null): number | null {
  if (!word || word.length < 3) return null;
  try { return Number(BigInt(word.slice(0, 66))); } catch { return null; }
}
/** ABI-decoded address[] (a dynamic array as the only return value). */
export function decodeAddressArray(data: string | null): string[] | null {
  if (!data) return null;
  const hex = data.replace(/^0x/, "");
  try {
    const off = Number(BigInt(`0x${hex.slice(0, 64)}`)) * 2;
    const n = Number(BigInt(`0x${hex.slice(off, off + 64)}`));
    if (n > 200 || hex.length < off + 64 + n * 64) return null;
    return Array.from({ length: n }, (_, i) => `0x${hex.slice(off + 64 + i * 64 + 24, off + 128 + i * 64)}`);
  } catch {
    return null;
  }
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Follow an upgrader address to what actually holds the power. */
export async function resolveControl(chain: string, address: string, path: string[] = [], depth = 0, seen: string[] = []): Promise<Control> {
  // contracts that own each other (a governance executor owned by the governor it serves) are a DAO
  if (seen.includes(address)) return { kind: "governance", address, path: [...path, `governance loop back to ${short(address)}`] };
  const code = await getCode(chain, address);
  if (code === null) return { kind: "unknown", address, path: [...path, `${short(address)} (couldn't read)`] };
  if (code === "0x") return { kind: "key", address, path: [...path, `key ${short(address)}`] };
  const [thr, owners] = await Promise.all([ethCall(chain, address, SEL.getThreshold), ethCall(chain, address, SEL.getOwners)]);
  const threshold = wordToNumber(thr);
  const list = decodeAddressArray(owners);
  if (threshold && list?.length) return { kind: "multisig", address, threshold, owners: list.length, path: [...path, `Safe ${short(address)}, ${threshold} of ${list.length}`] };
  const delay = wordToNumber(await ethCall(chain, address, SEL.getMinDelay)) ?? wordToNumber(await ethCall(chain, address, SEL.delay));
  if (delay !== null && delay < 10 * 365 * 86400) return { kind: "timelock", address, delaySec: delay, path: [...path, `timelock ${short(address)}, ${Math.round(delay / 3600)}h delay`] };
  if ((await ethCall(chain, address, SEL.votingDelay)) !== null) return { kind: "governance", address, path: [...path, `governor ${short(address)}`] };
  if (wordToAddress(await ethCall(chain, address, SEL.kernel))) return { kind: "governance", address, path: [...path, `Aragon DAO app ${short(address)}`] };
  if (depth < 3) {
    for (const sel of [SEL.owner, SEL.admin]) {
      const next = wordToAddress(await ethCall(chain, address, sel));
      if (next && next !== address) return resolveControl(chain, next, [...path, `${short(address)} owned by`], depth + 1, [...seen, address]);
    }
  }
  return { kind: "contract", address, path: [...path, `contract ${short(address)}`] };
}

export async function checkContract(c: ContractCandidate): Promise<ContractCheck> {
  const { chain, address } = c;
  const [info, impl, admin, beacon, zosImpl, zosAdmin] = await Promise.all([
    hasExplorer(chain) ? addressInfo(chain, address) : Promise.resolve(null),
    storageAt(chain, address, SLOT.impl), storageAt(chain, address, SLOT.admin), storageAt(chain, address, SLOT.beacon),
    storageAt(chain, address, SLOT.zosImpl), storageAt(chain, address, SLOT.zosAdmin),
  ]);
  const base = { chain, address, name: info?.name ?? null, verified: info ? info.verified : null, why: c.why, valueUsd: c.valueUsd };
  const slotImpl = wordToAddress(impl) ?? wordToAddress(zosImpl);
  const beaconAddr = wordToAddress(beacon);
  const proxyType = info?.proxyType ?? (slotImpl ? (wordToAddress(impl) ? "eip1967" : "zeppelinos") : beaconAddr ? "beacon" : null);
  const implementation = info?.implementation ?? slotImpl;

  if (info && !info.isContract) {
    return { ...base, proxyType: null, implementation: null, control: { kind: "key", address, path: ["a plain key, not a contract"] }, upgrades: [] };
  }
  if (!proxyType || NOT_UPGRADEABLE.has(proxyType)) {
    return { ...base, proxyType, implementation, control: { kind: "fixed", address: null, path: ["no standard proxy: the code can't be swapped"] }, upgrades: [] };
  }
  // the upgrader: admin slot, else the beacon, else owner()/admin() as seen through the proxy (UUPS, diamonds)
  let upgrader = wordToAddress(admin) ?? wordToAddress(zosAdmin) ?? beaconAddr;
  let via = upgrader === beaconAddr && beaconAddr ? "beacon" : "proxy admin";
  if (!upgrader) {
    for (const [sel, name] of [[SEL.addressesProvider, "addresses provider"], [SEL.owner, "owner()"], [SEL.admin, "admin()"]] as const) {
      upgrader = wordToAddress(await ethCall(chain, address, sel));
      if (upgrader) { via = name; break; }
    }
  }
  const [control, upgrades] = await Promise.all([
    upgrader ? resolveControl(chain, upgrader, [via]) : Promise.resolve<Control>({ kind: "unknown", address: null, path: ["upgradeable; upgrader not readable"] }),
    hasExplorer(chain) ? upgradeHistory(chain, address) : Promise.resolve(null),
  ]);
  return { ...base, proxyType, implementation, control, upgrades };
}
