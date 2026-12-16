/** Shared shapes. Everything the UI shows is built from these, whether the data is live or sample. */

export type PositionType = "deposit" | "loan" | "locked" | "staked" | "reward" | "wallet" | "investment";

/** One position of one wallet, flattened from Zerion's positions endpoint. */
export interface Holding {
  dappId: string | null;        // Zerion dapp id ("aave-v3"); null for plain wallet tokens
  dappName: string | null;
  chain: string;                // Zerion chain id ("ethereum", "base")
  type: PositionType;
  name: string;                 // Zerion's position name
  symbol: string;
  fungibleId: string;
  tokenAddress: string | null;  // on this chain; null for the native asset
  decimals: number;
  quantity: number;
  price: number;
  valueUsd: number;
  poolAddress?: string | null;  // contract the position sits in (Zerion's pool_address), when given
}

/** Cached scan of one wallet: what it holds inside apps, and its total. */
export interface WalletSnapshot {
  address: string;
  fetchedAt: string;            // ISO
  totalUsd: number;             // whole wallet, every position type
  holdings: Holding[];          // positions inside apps (Zerion "complex" positions)
}

/** An approval the wallet granted, read from its decoded transaction history. */
export interface ApprovalEvent {
  chain: string;
  txHash: string;
  minedAt: string;              // ISO
  dappId: string | null;        // app the approval transaction was made through
  dappName: string | null;
  tokenAddress: string;
  fungibleId: string | null;
  symbol: string;
  decimals: number;
  spender: string;
}

/** An approval after the live check on-chain. */
export interface CheckedApproval extends ApprovalEvent {
  /** live = allowance > 0 now; revoked = 0 now; unchecked = chain not supported or lookup failed */
  status: "live" | "revoked" | "unchecked";
  unlimited: boolean;
  allowance: number | null;     // in tokens
  balance: number | null;       // wallet's balance of the token, in tokens
  atRiskUsd: number;            // min(allowance, balance) × price
}

export type WatchKind = "treasury" | "user";

export interface WatchEntry {
  id: string;
  org: string;                  // organisation the wallet belongs to ("Uniswap DAO")
  address: string;              // lowercase 0x address
  kind: WatchKind;
  source: string;               // "manual", "DefiLlama treasury adapters", "sample"
  createdAt: string;
}

/** One row of the exposure map: watched money per app. */
export interface MapRow {
  dappId: string;
  dappName: string;
  valueUsd: number;
  wallets: number;
  orgs: number;
  chains: string[];
  top: { org: string; valueUsd: number; share: number } | null;  // org with the largest share of its own money here
}

/** One exposed organisation in a drill, before approvals are checked. */
export interface Exposure {
  org: string;
  kind: WatchKind;
  wallets: string[];            // exposed wallets of this org
  exposedUsd: number;
  orgTotalUsd: number;          // what the org's wallets hold before debts (net total + borrowed)
  share: number;                // exposedUsd / orgTotalUsd (holdings before debts), 0..1
  types: PositionType[];
  positions: Holding[];
}
