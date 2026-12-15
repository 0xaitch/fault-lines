/**
 * Live allowance and balance checks on public RPC nodes (publicnode.com, free, no key).
 * Read-only eth_call; never sends a transaction. Keyed by Zerion's chain ids.
 */
const RPC: Record<string, string> = {
  ethereum: "https://ethereum-rpc.publicnode.com",
  base: "https://base-rpc.publicnode.com",
  arbitrum: "https://arbitrum-one-rpc.publicnode.com",
  optimism: "https://optimism-rpc.publicnode.com",
  "binance-smart-chain": "https://bsc-rpc.publicnode.com",
  polygon: "https://polygon-bor-rpc.publicnode.com",
  avalanche: "https://avalanche-c-chain-rpc.publicnode.com",
  xdai: "https://gnosis-rpc.publicnode.com",
  linea: "https://linea-rpc.publicnode.com",
  scroll: "https://scroll-rpc.publicnode.com",
};

export const supportsChain = (chain: string) => chain in RPC;

const pad = (addr: string) => addr.toLowerCase().replace(/^0x/, "").padStart(64, "0");

/** One JSON-RPC request; null on any failure (unsupported chain, timeout, error reply). */
export async function rpc(chain: string, method: string, params: unknown[]): Promise<string | null> {
  const url = RPC[chain];
  if (!url) return null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: unknown };
    return typeof body.result === "string" ? body.result : null;
  } catch {
    return null;
  }
}

/** Raw return data of a read-only call; null when it reverts or returns nothing. */
export async function ethCall(chain: string, to: string, data: string): Promise<string | null> {
  const r = await rpc(chain, "eth_call", [{ to, data }, "latest"]);
  return r && r !== "0x" ? r : null;
}

async function call(chain: string, to: string, data: string): Promise<bigint | null> {
  const r = await ethCall(chain, to, data);
  return r ? BigInt(r.slice(0, 66)) : null;
}

/** "0x" for a plain key (no code), null when it can't be read. */
export const getCode = (chain: string, address: string) => rpc(chain, "eth_getCode", [address, "latest"]);
export const storageAt = (chain: string, address: string, slot: string) => rpc(chain, "eth_getStorageAt", [address, slot, "latest"]);

/** ERC-20 allowance(owner, spender) in base units; null when it can't be read. */
export const allowanceOf = (chain: string, token: string, owner: string, spender: string) =>
  call(chain, token, `0xdd62ed3e${pad(owner)}${pad(spender)}`);

/** ERC-20 balanceOf(owner) in base units; null when it can't be read. */
export const balanceOf = (chain: string, token: string, owner: string) =>
  call(chain, token, `0x70a08231${pad(owner)}`);

/** Allowances this large are "unlimited" in practice (max uint256 and near it). */
export const UNLIMITED = 2n ** 128n;

export const toUnits = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals;
