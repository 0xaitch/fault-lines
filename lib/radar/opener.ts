/**
 * First message for an exposed organisation. Template-based, no LLM: it leads with the most useful
 * fact (a live approval they can revoke) and offers help, never fear. You edit and send it yourself.
 */
import { formatUsd } from "./score";
import type { CheckedApproval, Exposure } from "./types";

export function opener(e: Exposure, dappName: string, approvals: CheckedApproval[] | null, mode: "drill" | "incident" = "drill"): string {
  const live = (approvals ?? []).filter((a) => a.status === "live").sort((a, b) => b.atRiskUsd - a.atRiskUsd);
  const share = Math.round(e.share * 100);
  const where = mode === "incident" ? `with ${dappName} under attack` : `if ${dappName} had an incident`;
  if (live.length) {
    const a = live[0];
    const amount = a.unlimited ? `an unlimited ${a.symbol} approval` : `a live ${a.symbol} approval`;
    const more = live.length > 1 ? ` (and ${live.length - 1} more)` : "";
    return `Noticed ${e.org} still has ${amount} to ${dappName}${more}, covering about ${formatUsd(a.atRiskUsd)} that could be pulled ${where}. Revoking it takes one transaction. Happy to send a short note on your other open approvals and positions, free, no call needed.`;
  }
  return `${e.org} has about ${formatUsd(e.exposedUsd)} in ${dappName}, roughly ${share}% of its money we can see on-chain. We put together a short exposure note: what that position depends on and what to check ${where}. Want it? Free, no call needed.`;
}
