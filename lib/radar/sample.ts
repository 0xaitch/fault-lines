/**
 * Sample mode: used only when ZERION_API_KEY is not set, so the app can be seen working before a key
 * exists. Every organisation, app, address and amount here is invented, and the UI labels it.
 * The addresses are placeholders (0x5a3e…), not real wallets.
 */
import type { ApprovalEvent, Holding, PositionType, WalletSnapshot, WatchEntry } from "./types";

const addr = (n: number) => `0x5a3e${n.toString(16).padStart(36, "0")}`;

const APPS: Record<string, string> = {
  "meridian-lend": "Meridian Lend",
  "aster-perps": "Aster Perps",
  "quartz-bridge": "Quartz Bridge",
  "fenwick-swap": "Fenwick Swap",
  "lumen-restake": "Lumen Restake",
};
const TOKEN = { USDC: addr(9001), WETH: addr(9002), DAI: addr(9003) };

type P = [dapp: string, type: PositionType, symbol: keyof typeof TOKEN, usd: number];
const ORGS: { org: string; wallets: { total: number; positions: P[] }[] }[] = [
  { org: "Halcyon DAO", wallets: [
    { total: 30.2e6, positions: [["meridian-lend", "deposit", "USDC", 5.1e6], ["quartz-bridge", "deposit", "WETH", 2.6e6], ["fenwick-swap", "deposit", "WETH", 1.2e6]] },
    { total: 13.9e6, positions: [["meridian-lend", "deposit", "WETH", 1.1e6], ["aster-perps", "deposit", "USDC", 0.9e6]] },
  ] },
  { org: "Corvid Finance", wallets: [
    { total: 17.7e6, positions: [["meridian-lend", "deposit", "USDC", 3.9e6], ["aster-perps", "staked", "USDC", 1.9e6], ["lumen-restake", "staked", "WETH", 0.8e6]] },
  ] },
  { org: "Tessellate Labs", wallets: [
    { total: 2.9e6, positions: [["meridian-lend", "deposit", "DAI", 0.91e6], ["aster-perps", "deposit", "USDC", 0.52e6]] },
  ] },
  { org: "Northwind Vault", wallets: [
    { total: 21.5e6, positions: [["meridian-lend", "staked", "USDC", 1.4e6], ["lumen-restake", "staked", "WETH", 2.6e6], ["fenwick-swap", "deposit", "USDC", 3.1e6]] },
    { total: 18.5e6, positions: [["meridian-lend", "deposit", "WETH", 1.0e6], ["meridian-lend", "loan", "USDC", 0.6e6]] },
  ] },
  { org: "Opal Collective", wallets: [
    { total: 21.3e6, positions: [["meridian-lend", "deposit", "WETH", 0.64e6], ["aster-perps", "deposit", "USDC", 1.9e6], ["fenwick-swap", "deposit", "DAI", 1.5e6]] },
  ] },
  { org: "Kestrel Protocol", wallets: [
    { total: 22e6, positions: [["meridian-lend", "deposit", "USDC", 0.22e6], ["quartz-bridge", "deposit", "WETH", 1.1e6]] },
  ] },
];

/** Live approvals per sample wallet index: [app, token, allowance in tokens (Infinity = unlimited)]. */
const APPROVALS: Record<number, [string, keyof typeof TOKEN, number, number][]> = {
  // [dapp, token, allowance, wallet balance]
  1: [["meridian-lend", "USDC", Infinity, 2.3e6], ["fenwick-swap", "WETH", 0, 0]],
  2: [["meridian-lend", "WETH", 120, 260]],
  3: [["meridian-lend", "USDC", Infinity, 0.8e6], ["aster-perps", "USDC", 5e5, 3e5]],
  4: [["meridian-lend", "DAI", Infinity, 0.4e6]],
  7: [["meridian-lend", "WETH", 40, 30]],
};
const PRICE: Record<keyof typeof TOKEN, number> = { USDC: 1, DAI: 1, WETH: 3400 };

let counter = 0;
const wallets = ORGS.flatMap((o) => o.wallets.map((w) => ({ org: o.org, index: ++counter, ...w })));

export const sampleWatch = (): WatchEntry[] =>
  wallets.map((w) => ({ id: `sample-${w.index}`, org: w.org, address: addr(w.index), kind: "treasury", source: "sample", createdAt: "2026-12-15T00:00:00.000Z" }));

const byAddress = new Map(wallets.map((w) => [addr(w.index), w]));

export function sampleSnapshot(address: string): WalletSnapshot {
  const w = byAddress.get(address);
  const holdings: Holding[] = (w?.positions ?? []).map(([dapp, type, symbol, usd]) => ({
    dappId: dapp, dappName: APPS[dapp], chain: "ethereum", type, name: `${symbol} ${type}`, symbol,
    fungibleId: symbol.toLowerCase(), tokenAddress: TOKEN[symbol], decimals: symbol === "WETH" ? 18 : 6,
    quantity: usd / PRICE[symbol], price: PRICE[symbol], valueUsd: usd,
  }));
  return { address, fetchedAt: new Date().toISOString(), totalUsd: w?.total ?? 0, holdings };
}

export function sampleApprovals(address: string): (ApprovalEvent & { sample: { allowance: number; balance: number; price: number } })[] {
  const w = byAddress.get(address);
  if (!w) return [];
  return (APPROVALS[w.index] ?? []).map(([dapp, symbol, allowance, balance], i) => ({
    chain: "ethereum", txHash: `0x${"ab".repeat(31)}${i.toString(16).padStart(2, "0")}`,
    minedAt: new Date(Date.now() - (i + 1) * 120 * 86400_000).toISOString(),
    dappId: dapp, dappName: APPS[dapp], tokenAddress: TOKEN[symbol], fungibleId: symbol.toLowerCase(), symbol,
    decimals: symbol === "WETH" ? 18 : 6, spender: addr(8000 + Object.keys(APPS).indexOf(dapp)),
    sample: { allowance, balance, price: PRICE[symbol] },
  }));
}

/** Plain token balances for the wallet view in sample mode. */
export function sampleSimple(address: string): Holding[] {
  const w = byAddress.get(address);
  if (!w) return [];
  const inApps = w.positions.reduce((n, p) => n + p[3], 0);
  const rest = Math.max(0, w.total - inApps);
  return [
    { dappId: null, dappName: null, chain: "ethereum", type: "wallet", name: "USD Coin", symbol: "USDC", fungibleId: "usdc", tokenAddress: TOKEN.USDC, decimals: 6, quantity: rest * 0.6, price: 1, valueUsd: rest * 0.6 },
    { dappId: null, dappName: null, chain: "ethereum", type: "wallet", name: "Wrapped Ether", symbol: "WETH", fungibleId: "weth", tokenAddress: TOKEN.WETH, decimals: 18, quantity: (rest * 0.4) / PRICE.WETH, price: PRICE.WETH, valueUsd: rest * 0.4 },
  ];
}
