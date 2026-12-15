/** Phase 4 shapes: the BD pipeline. A lead is one organisation (or protocol team) you reach out to. */

export const STAGES = ["new", "contacted", "replied", "meeting", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const OPEN_STAGES: Stage[] = ["new", "contacted", "replied", "meeting"];

export interface LeadEvent {
  at: string;
  type: "created" | "stage" | "message" | "reply" | "note" | "activity";
  text: string;
  chain?: string;
  tx?: string;                  // on-chain activity: the transaction, for de-duplication and links
  via?: "check" | "webhook";    // how on-chain activity arrived
}

export interface Lead {
  id: string;
  kind: "org" | "protocol";     // an exposed organisation, or a protocol's own team
  name: string;
  dappId: string;
  dappName: string;
  alertId: string | null;       // the incident it was raised for, if any
  wallets: string[];            // org leads: their exposed wallets, watched for activity
  exposedUsd: number;
  stage: Stage;
  contact: string;              // free text: a handle, email or channel
  message: string;              // the message drafted or sent
  createdAt: string;
  updatedAt: string;
  contactedAt: string | null;
  followUpAt: string | null;    // a date you set for the next step
  events: LeadEvent[];          // newest first
  dismissed: string[];          // nudge keys dismissed
  activityCheckedAt: string | null;
}

export interface Activity {
  at: string;
  chain: string;
  tx: string;
  kind: "revoke" | "withdraw" | "app" | "move-out";
  text: string;
}

export interface Nudge {
  key: string;
  leadId: string;
  leadName: string;
  kind: "incident" | "acted" | "due" | "quiet" | "new";
  text: string;
  at: string;
  priority: number;             // higher first
}
