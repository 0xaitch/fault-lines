/**
 * Zerion REST API (https://developers.zerion.io). Server-side only: the key never reaches the browser.
 *
 * Auth is HTTP Basic with the key as the username and an empty password. 429 (rate limit) and 503
 * (data being prepared) are retried, waiting for Retry-After when Zerion sends it. Requests run
 * through a small queue (ZERION_CONCURRENCY, default 2) so a scan doesn't burst past the plan's limit.
 */
import type { ApprovalEvent, Holding, PositionType } from "@/lib/radar/types";

const BASE = "https://api.zerion.io/v1";

export class ZerionError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const hasZerionKey = () => !!process.env.ZERION_API_KEY;

const auth = () => `Basic ${Buffer.from(`${process.env.ZERION_API_KEY ?? ""}:`).toString("base64")}`;

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  const max = Math.max(1, Number(process.env.ZERION_CONCURRENCY) || 2);
  if (active >= max) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET a Zerion path (or a links.next URL Zerion returned) with retries. */
export async function zget<T>(pathOrUrl: string, params: Record<string, string> = {}): Promise<T> {
  if (!hasZerionKey()) throw new ZerionError(401, "ZERION_API_KEY is not set");
  const url = new URL(pathOrUrl.startsWith("https://") ? pathOrUrl : `${BASE}${pathOrUrl}`);
  // only ever follow links back to Zerion's API
  if (url.hostname !== "api.zerion.io") throw new ZerionError(400, "refusing a non-Zerion URL");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await slot(() =>
      fetch(url, {
        headers: { authorization: auth(), accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      }),
    );
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 || res.status === 503 || res.status >= 500) {
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(Math.min(15_000, retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt));
      continue;
    }
    let detail = res.statusText;
    try {
      const body = (await res.json()) as { errors?: { title?: string; detail?: string }[] };
      detail = body.errors?.[0]?.detail ?? body.errors?.[0]?.title ?? detail;
    } catch { /* not JSON */ }
    throw new ZerionError(res.status, detail);
  }
  throw new ZerionError(429, "Zerion is rate limiting this key; try again in a minute");
}

/* ---------------- raw shapes (only the fields used) ---------------- */

interface ZFungible {
  id: string;
  name: string;
  symbol: string;
  implementations?: { chain_id: string; address: string | null; decimals: number }[];
}

interface ZPosition {
  id: string;
  attributes: {
    name: string;
    position_type: PositionType | null;
    value: number | null;
    price: number | null;
    quantity: { float: number };
    fungible_info: ZFungible;
    application_metadata?: { name?: string } | null;
    flags?: { is_trash?: boolean };
  };
  relationships: {
    chain: { data: { id: string } };
    dapp?: { data?: { id: string } | null };
  };
}

interface ZTransaction {
  id: string;
  attributes: {
    operation_type: string;
    hash: string;
    mined_at: string;
    status: string;
    approvals: { fungible_info: ZFungible | null; act_id?: string }[];
    acts?: { id: string; type: string; counterparty_address?: string }[];
    application_metadata?: { name?: string } | null;
  };
  relationships: {
    chain: { data: { id: string } };
    dapp?: { data?: { id: string } | null };
  };
}

/* ---------------- parsing (pure, tested) ---------------- */

export function toHolding(p: ZPosition): Holding {
  const a = p.attributes;
  const chain = p.relationships.chain.data.id;
  const impl = a.fungible_info.implementations?.find((i) => i.chain_id === chain);
  const dappId = p.relationships.dapp?.data?.id ?? null;
  return {
    dappId,
    dappName: dappId ? (a.application_metadata?.name ?? dappId) : null,
    chain,
    type: a.position_type ?? "wallet",
    name: a.name,
    symbol: a.fungible_info.symbol,
    fungibleId: a.fungible_info.id,
    tokenAddress: impl?.address?.toLowerCase() ?? null,
    decimals: impl?.decimals ?? 18,
    quantity: a.quantity.float,
    price: a.price ?? 0,
    valueUsd: a.value ?? 0,
  };
}

/** Approvals in a page of decoded transactions: one event per approved token and spender. */
export function toApprovals(txs: ZTransaction[]): ApprovalEvent[] {
  const out: ApprovalEvent[] = [];
  for (const tx of txs) {
    const a = tx.attributes;
    if (a.status === "failed") continue;
    const chain = tx.relationships.chain.data.id;
    const dappId = tx.relationships.dapp?.data?.id ?? null;
    const approveActs = (a.acts ?? []).filter((x) => x.type === "approve" && x.counterparty_address);
    for (const ap of a.approvals ?? []) {
      const f = ap.fungible_info;
      if (!f) continue; // NFT approvals are out of scope for now
      // the approval's own act names the spender; with no act link, a single approve act still does
      const act = approveActs.find((x) => x.id === ap.act_id) ?? (approveActs.length === 1 ? approveActs[0] : undefined);
      const impl = f.implementations?.find((i) => i.chain_id === chain);
      if (!act?.counterparty_address || !impl?.address) continue;
      out.push({
        chain,
        txHash: a.hash,
        minedAt: a.mined_at,
        dappId,
        dappName: dappId ? (a.application_metadata?.name ?? dappId) : null,
        tokenAddress: impl.address.toLowerCase(),
        fungibleId: f.id,
        symbol: f.symbol,
        decimals: impl.decimals,
        spender: act.counterparty_address.toLowerCase(),
      });
    }
  }
  return out;
}

/* ---------------- endpoints ---------------- */

type PositionsMode = "only_simple" | "only_complex" | "no_filter";

/**
 * Positions of a wallet. only_simple = plain tokens; only_complex = positions inside apps. Complex
 * and no_filter use Zerion's smaller "advanced" quota, so scans ask for complex only.
 */
export async function positions(address: string, mode: PositionsMode, dappIds?: string[]): Promise<Holding[]> {
  const params: Record<string, string> = { "filter[positions]": mode, "filter[trash]": "only_non_trash", currency: "usd", sort: "-value" };
  if (dappIds?.length) params["filter[dapp_ids]"] = dappIds.slice(0, 25).join(",");
  const body = await zget<{ data: ZPosition[] }>(`/wallets/${address}/positions/`, params);
  return body.data.filter((p) => !p.attributes.flags?.is_trash).map(toHolding);
}

/** Whole-wallet value across every position type (a standard request, not the advanced quota). */
export async function portfolioTotal(address: string): Promise<number> {
  const body = await zget<{ data: { attributes: { total?: { positions?: number } } } }>(
    `/wallets/${address}/portfolio`, { currency: "usd", "filter[positions]": "no_filter" },
  );
  return body.data.attributes.total?.positions ?? 0;
}

/** Approvals from the wallet's decoded history, newest first, up to maxPages × 100 transactions. */
export async function approvals(address: string, maxPages = 3): Promise<ApprovalEvent[]> {
  const out: ApprovalEvent[] = [];
  let next: string | undefined = `/wallets/${address}/transactions/`;
  let params: Record<string, string> = { "filter[operation_types]": "approve", "page[size]": "100", currency: "usd" };
  for (let page = 0; next && page < maxPages; page++) {
    const body: { data: ZTransaction[]; links?: { next?: string } } = await zget(next, params);
    out.push(...toApprovals(body.data));
    next = body.links?.next;
    params = {}; // the next link already carries the filters
  }
  return out;
}
