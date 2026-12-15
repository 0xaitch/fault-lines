/**
 * Blockscout's public explorers (free, no key): whether a contract is a proxy, its implementation,
 * verified name, and its full upgrade history. Public RPC nodes only keep about a day of logs, so the
 * history comes from here. Any failure returns null ("couldn't read"), never an error.
 */
const HOST: Record<string, string> = {
  ethereum: "eth.blockscout.com", base: "base.blockscout.com", arbitrum: "arbitrum.blockscout.com", optimism: "optimism.blockscout.com",
  xdai: "gnosis.blockscout.com", polygon: "polygon.blockscout.com", scroll: "scroll.blockscout.com",
};
export const hasExplorer = (chain: string) => chain in HOST;

/** EIP-1967 Upgraded(address implementation) */
export const UPGRADED = "0xbc7cd75a20ee27fd9adebab32041f755214dbc6bffa90cc0225b39da2e5c2d3b";

async function get<T>(chain: string, path: string): Promise<T | null> {
  const host = HOST[chain];
  if (!host) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`https://${host}${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
      if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt)); continue; }
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }
  return null;
}

export interface AddressInfo { isContract: boolean; name: string | null; verified: boolean; proxyType: string | null; implementation: string | null }

export async function addressInfo(chain: string, address: string): Promise<AddressInfo | null> {
  const d = await get<{ is_contract?: boolean; name?: string | null; is_verified?: boolean; proxy_type?: string | null; implementations?: { address_hash?: string; address?: string; name?: string | null }[] }>(chain, `/api/v2/addresses/${address}`);
  if (!d) return null;
  const impl = d.implementations?.[0];
  const implName = impl?.name ?? null;
  return {
    isContract: !!d.is_contract,
    name: implName ?? d.name ?? null,
    verified: !!d.is_verified,
    proxyType: d.proxy_type && d.proxy_type !== "unknown" ? d.proxy_type : null,
    implementation: (impl?.address_hash ?? impl?.address ?? null)?.toLowerCase() ?? null,
  };
}

/** Every Upgraded event the contract has emitted, newest first. */
export async function upgradeHistory(chain: string, address: string): Promise<{ at: string; tx: string; implementation: string | null }[] | null> {
  const d = await get<{ message?: string; result?: { timeStamp: string; transactionHash: string; topics: (string | null)[] }[] | string }>(
    chain, `/api/?module=logs&action=getLogs&address=${address}&topic0=${UPGRADED}&fromBlock=0&toBlock=latest`,
  );
  if (!d) return null;
  if (!Array.isArray(d.result)) return d.message === "No logs found" ? [] : null;
  return d.result
    .map((l) => ({ at: new Date(Number(l.timeStamp) * 1000).toISOString(), tx: l.transactionHash, implementation: l.topics[1] ? `0x${l.topics[1].slice(-40)}` : null }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
