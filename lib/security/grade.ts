/**
 * Protocol risk, 0–100 (higher = more likely to break), from what could be measured. Plain arithmetic
 * like the fit score: every point is shown, unmeasured factors are left out and the rest scaled up.
 * Pure, tested in grade.test.ts.
 */
import type { ContractCheck, Control, Factor, ProtocolSecurity } from "./types";

export const RISK_WEIGHTS = { control: 35, code: 5, upgrades: 15, audits: 15, record: 20, age: 10 } as const;
const DAY = 86400_000;

/** How much risk an upgrader carries, 0..1. */
export function controlRisk(c: Control): number {
  switch (c.kind) {
    case "key": return 1;
    case "unknown": case "contract": return 0.6;
    case "multisig": return (c.threshold ?? 1) <= 2 || (c.owners ?? 1) <= 3 ? 0.7 : 0.4;
    case "timelock": return (c.delaySec ?? 0) < 48 * 3600 ? 0.35 : 0.15;
    case "governance": return 0.2;
    case "fixed": return 0;
  }
}

export function describeControl(c: Control): string {
  switch (c.kind) {
    case "key": return "upgradeable by a single key";
    case "multisig": return `upgradeable by a ${c.threshold}-of-${c.owners} Safe, no timelock`;
    case "timelock": return `upgrades wait ${Math.round((c.delaySec ?? 0) / 3600)}h in a timelock`;
    case "governance": return "upgraded by a governance vote";
    case "contract": return "upgradeable by a contract we couldn't identify";
    case "unknown": return "upgradeable; who holds the key couldn't be read";
    case "fixed": return "not upgradeable";
  }
}

export const label = (risk: number | null): ProtocolSecurity["label"] => (risk === null ? "unknown" : risk >= 55 ? "high" : risk >= 30 ? "medium" : "low");

const ago = (iso: string, now: number) => Math.floor((now - Date.parse(iso)) / DAY);

export function grade(input: Pick<ProtocolSecurity, "contracts" | "llama" | "hacks">, now = Date.now()): { risk: number | null; label: ProtocolSecurity["label"]; partial: boolean; factors: Factor[] } {
  const { contracts, llama, hacks } = input;
  const W = RISK_WEIGHTS;
  const f: Factor[] = [];

  const worst = contracts.reduce<ContractCheck | null>((w, c) => (!w || controlRisk(c.control) > controlRisk(w.control) ? c : w), null);
  f.push(worst
    ? { key: "control", label: "Who can change the code", weight: W.control, points: W.control * controlRisk(worst.control), note: `${worst.name ?? "a contract"} ${describeControl(worst.control)}` }
    : { key: "control", label: "Who can change the code", weight: W.control, points: null, note: "no contracts found yet" });

  const known = contracts.filter((c) => c.verified !== null);
  const unverified = known.filter((c) => c.verified === false);
  f.push(known.length
    ? { key: "code", label: "Verified source", weight: W.code, points: unverified.length ? W.code : 0, note: unverified.length ? `${unverified.length} of ${known.length} contracts unverified` : "all verified" }
    : { key: "code", label: "Verified source", weight: W.code, points: null, note: "not readable on this chain" });

  const history = contracts.filter((c) => c.upgrades !== null);
  const last = history.flatMap((c) => c.upgrades ?? []).sort((a, b) => b.at.localeCompare(a.at))[0];
  const days = last ? ago(last.at, now) : null;
  f.push(history.length
    ? { key: "upgrades", label: "Recent upgrades", weight: W.upgrades, points: days === null ? 0 : W.upgrades * (days <= 30 ? 1 : days <= 90 ? 0.6 : days <= 365 ? 0.25 : 0), note: days === null ? "never upgraded" : `last upgrade ${days} days ago` }
    : { key: "upgrades", label: "Recent upgrades", weight: W.upgrades, points: null, note: "history not readable" });

  const audits = llama?.audits ?? null;
  f.push(audits === null
    ? { key: "audits", label: "Audits", weight: W.audits, points: null, note: "no DefiLlama listing" }
    : { key: "audits", label: "Audits", weight: W.audits, points: W.audits * (audits === 0 ? 1 : audits === 1 ? 0.5 : 0.2), note: audits === 0 ? "none listed on DefiLlama" : `${audits}${audits >= 3 ? "+" : ""} listed on DefiLlama` });

  const lastHack = hacks[0] ? ago(hacks[0].date, now) : null;
  f.push({ key: "record", label: "Hack record", weight: W.record, points: lastHack === null ? 0 : W.record * (lastHack <= 365 ? 1 : 0.6), note: lastHack === null ? "none on DefiLlama's hack list" : `${hacks.length} hack${hacks.length > 1 ? "s" : ""}, last ${lastHack} days ago` });

  const age = llama?.listedAt ? ago(llama.listedAt, now) : null;
  f.push(age === null
    ? { key: "age", label: "Time live", weight: W.age, points: null, note: "unknown" }
    : { key: "age", label: "Time live", weight: W.age, points: W.age * (age < 180 ? 1 : age < 730 ? 0.5 : 0), note: age < 365 ? `${Math.max(1, Math.round(age / 30))} months` : `${(age / 365).toFixed(1)} years` });

  const measured = f.filter((x) => x.points !== null);
  const partial = f[0].points === null;
  if (measured.length < 2) return { risk: null, label: "unknown", partial, factors: f };
  const risk = Math.round((measured.reduce((n, x) => n + x.points!, 0) / measured.reduce((n, x) => n + x.weight, 0)) * 100);
  return { risk, label: label(risk), partial, factors: f };
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);
const CHAIN_NAME: Record<string, string> = { ethereum: "Ethereum", base: "Base", arbitrum: "Arbitrum", optimism: "Optimism", polygon: "Polygon", xdai: "Gnosis", "binance-smart-chain": "BNB Chain", avalanche: "Avalanche", linea: "Linea", scroll: "Scroll" };

/** First message to the protocol's own team, leading with the most serious finding. */
export function protocolOpener(s: ProtocolSecurity, watched: { valueUsd: number; orgs: number }, now = Date.now()): string {
  const money = watched.valueUsd > 0 ? ` About ${usd(watched.valueUsd)} of treasury money from ${watched.orgs} organisation${watched.orgs === 1 ? "" : "s"} we follow sits in ${s.dappName}, so they'd be hit first.` : "";
  const worst = [...s.contracts].sort((a, b) => controlRisk(b.control) - controlRisk(a.control))[0];
  const where = worst ? `${worst.name ?? "contract"} on ${CHAIN_NAME[worst.chain] ?? worst.chain} (${worst.address.slice(0, 6)}…${worst.address.slice(-4)})` : "";
  const offer = " We put together a short note on what we found and how teams usually close it. Want it? Free, no call needed.";
  if (worst && (worst.control.kind === "key" || (worst.control.kind === "multisig" && controlRisk(worst.control) >= 0.7))) {
    return `Noticed your ${where} is ${describeControl(worst.control)}.${money} A timelock in front of upgrades gives everyone time to react if that key is ever compromised.${offer}`;
  }
  const recent = s.contracts.flatMap((c) => (c.upgrades ?? []).map((u) => ({ c, u }))).sort((a, b) => b.u.at.localeCompare(a.u.at))[0];
  if (recent && now - Date.parse(recent.u.at) < 30 * DAY) {
    return `Saw your ${recent.c.name ?? "contract"} on ${CHAIN_NAME[recent.c.chain] ?? recent.c.chain} was upgraded ${Math.max(1, ago(recent.u.at, now))} days ago.${money} Fresh code is where most exploits land.${offer}`;
  }
  if (s.llama?.audits === 0) return `${s.dappName} has no audits listed on DefiLlama.${money}${offer}`;
  if (s.hacks[0]) return `${s.dappName} was hit before (${s.hacks[0].name}, ${new Date(s.hacks[0].date).getFullYear()}).${money}${s.contracts.length ? " We looked at how the contracts are controlled today." : ""}${offer}`;
  return `We reviewed who can change ${s.dappName}'s contracts${worst ? `: the ${where} is ${describeControl(worst.control)}` : ""}.${money}${offer}`;
}
