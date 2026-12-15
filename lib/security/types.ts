/** Phase 3 shapes: who can change each app's contracts, and what that means for risk. */

/**
 * Who holds the power to upgrade a contract (swap its code):
 * key        one private key (a plain address)
 * multisig   a Safe: threshold of owners
 * timelock   changes wait a delay before taking effect
 * governance a token-holder vote (a Governor contract)
 * contract   another contract we couldn't recognise
 * fixed      not upgradeable through any standard proxy pattern
 * unknown    upgradeable, but the upgrader couldn't be read
 */
export type ControlKind = "key" | "multisig" | "timelock" | "governance" | "contract" | "fixed" | "unknown";

export interface Control {
  kind: ControlKind;
  address: string | null;
  threshold?: number;           // multisig
  owners?: number;              // multisig
  delaySec?: number;            // timelock
  path: string[];               // how we got there, e.g. ["ProxyAdmin 0x12…", "Safe 3/5"]
}

export interface ContractCheck {
  chain: string;
  address: string;
  name: string | null;          // verified name on Blockscout
  verified: boolean | null;
  proxyType: string | null;     // "eip1967", "eip1822", "eip2535"… or null when not a proxy
  implementation: string | null;
  control: Control;
  upgrades: { at: string; tx: string; implementation: string | null }[] | null;  // null when history can't be read
  why: string;                  // how this contract was found: "holds $4.1M of positions" / "spender in 3 approvals"
  valueUsd: number;             // watched money in positions at this contract (0 for spenders)
}

export interface Factor { key: string; label: string; weight: number; points: number | null; note: string }

export interface ProtocolSecurity {
  dappId: string;
  dappName: string;
  llama: { id: string; name: string; audits: number | null; auditLinks: string[]; listedAt: string | null; forkedFrom: string[]; category: string | null } | null;
  hacks: { name: string; date: string; amountUsd: number | null; technique: string | null }[];
  contracts: ContractCheck[];
  risk: number | null;          // 0–100, higher = more likely to break; null when nothing could be measured
  label: "high" | "medium" | "low" | "unknown";
  partial: boolean;             // no contracts read: the risk rests on track record alone
  factors: Factor[];
  checkedAt: string;
  sample?: boolean;
}

export interface ContractCandidate { chain: string; address: string; why: string; valueUsd: number }
