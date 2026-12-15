"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { opener } from "@/lib/radar/opener";
import { scoreExposure, type ScoreBreakdown } from "@/lib/radar/score";
import type { CheckedApproval, Exposure } from "@/lib/radar/types";
import { ago, api, pct, short, txLink, usd } from "../../_ui/client";
import { SampleBanner } from "../../_ui/sample-banner";

interface DrillData { dappId: string; dappName: string; exposures: Exposure[]; scanned: number; wallets: number; sample: boolean }

const FACTOR_LABEL: Record<string, string> = {
  approvals: "Open approvals", security: "Protocol security", share: "Share of their money", dollars: "Dollar size", path: "How it's exposed", fit: "Fit with your firm",
};

export default function DrillPage() {
  return <Suspense><Drill /></Suspense>;
}

function Drill() {
  const { dappId } = useParams<{ dappId: string }>();
  const incident = useSearchParams().get("mode") === "incident";
  const [data, setData] = useState<DrillData | null>(null);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Record<string, CheckedApproval[] | "failed">>({});
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const d = await api<DrillData>(`/api/drill/${encodeURIComponent(dappId)}`);
        if (!live) return;
        setData(d);
        // check approvals wallet by wallet, three at a time, so rows fill in as results arrive
        const queue = d.exposures.flatMap((e) => e.wallets);
        const worker = async () => {
          for (let w = queue.shift(); w && live; w = queue.shift()) {
            try {
              const r = await api<{ approvals: CheckedApproval[] }>(`/api/approvals/${w}?dapp=${encodeURIComponent(dappId)}`);
              if (live) setChecks((c) => ({ ...c, [w]: r.approvals }));
            } catch {
              if (live) setChecks((c) => ({ ...c, [w]: "failed" }));
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [dappId]);

  const rows = useMemo(() => {
    if (!data) return [];
    return data.exposures.map((e) => {
      const per = e.wallets.map((w) => checks[w]);
      const done = per.every((c) => c !== undefined);
      const failed = per.some((c) => c === "failed");
      const approvals = done ? per.flatMap((c) => (Array.isArray(c) ? c : [])) : null;
      const s: ScoreBreakdown = scoreExposure(e, approvals);
      return { e, approvals, done, failed, s, message: opener(e, data.dappName, approvals, incident ? "incident" : "drill") };
    }).sort((a, b) => b.s.score - a.s.score);
  }, [data, checks, incident]);

  const checked = data ? data.exposures.flatMap((e) => e.wallets).filter((w) => checks[w] !== undefined).length : 0;
  const totalWallets = data ? data.exposures.reduce((n, e) => n + e.wallets.length, 0) : 0;
  const atStake = rows.reduce((n, r) => n + r.e.exposedUsd, 0);
  const withLive = rows.filter((r) => r.approvals?.some((a) => a.status === "live")).length;

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <p className="small"><Link href="/">← Exposure map</Link></p>
        {incident && (
          <div className="panel" style={{ borderColor: "var(--claret)", borderWidth: 2 }} role="note">
            <b className="warn">Incident in progress.</b> {data?.dappName ?? dappId} has an open exploit alert. Live approvals below can still be drained; reach those organisations first. <Link href="/alerts">See the alert</Link>
          </div>
        )}
        <h1>{incident ? `${data?.dappName ?? dappId} is under attack: who is exposed` : `If ${data?.dappName ?? dappId} were drained right now`}</h1>
        <p className="lede">Who on your watchlist has money inside it, how much of their own money that is, and who still has approvals open to it. Approvals are read from Zerion&apos;s decoded history and confirmed live on-chain.</p>
        {error && <p className="error" role="alert">{error}</p>}
        {data && (
          <div className="stats">
            <div><b>{rows.length}</b><span>organisations exposed</span></div>
            <div><b>{usd(atStake)}</b><span>at stake</span></div>
            <div><b>{withLive}</b><span>with live approvals</span></div>
            <div><b>{checked} / {totalWallets}</b><span>wallets checked</span></div>
          </div>
        )}
        {data && data.scanned < data.wallets && (
          <p className="small muted">{data.wallets - data.scanned} watchlist wallets haven&apos;t been scanned in the last day and aren&apos;t included. <Link href="/">Scan from the map.</Link></p>
        )}
        {data && rows.length === 0 && <div className="panel empty"><p>No one on your watchlist has money in this app.</p></div>}
        {rows.length > 0 && (
          <div className="panel scroll">
            <table className="stack">
              <thead><tr><th>Organisation</th><th>Exposed</th><th>Of their money</th><th>Live approvals</th><th>Score</th><th /></tr></thead>
              <tbody>
                {rows.map(({ e, approvals, done, failed, s, message }) => {
                  const live = (approvals ?? []).filter((a) => a.status === "live");
                  const isOpen = open === e.org;
                  return (
                    <Fragment key={e.org}>
                      <tr className={isOpen ? "open" : undefined}>
                        <td><b>{e.org}</b><div className="small muted">{e.wallets.length} wallet{e.wallets.length > 1 ? "s" : ""} · {e.types.join(", ")}</div></td>
                        <td className="n" data-l="Exposed">{usd(e.exposedUsd)}</td>
                        <td className="n" data-l="Of their money">{pct(e.share)}</td>
                        <td data-l="Live approvals">{!done ? <span className="muted small">checking…</span> : live.length ? <span className="warn">{live.length} · {usd(s.atRiskUsd)}</span> : <span className="muted">none{failed ? " (some checks failed)" : ""}</span>}</td>
                        <td data-l="Score"><span className={`score ${!done ? "wait" : s.score >= 70 ? "hi" : ""}`}>{s.score}</span></td>
                        <td><button className="btn small ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.org)}>{isOpen ? "Close" : "Details"}</button></td>
                      </tr>
                      {isOpen && (
                        <tr className="open">
                          <td colSpan={6}>
                            <h3>Positions in {data!.dappName}</h3>
                            <ul className="small">
                              {e.positions.map((p, i) => (
                                <li key={i}>{p.name} · {usd(p.valueUsd)} · {p.chain}</li>
                              ))}
                            </ul>
                            <p className="small">Wallet view: {e.wallets.map((w, i) => <Fragment key={w}>{i ? ", " : ""}<Link href={`/wallet/${w}`} className="mono">{short(w)}</Link></Fragment>)}</p>
                            <h3>Approvals given through {data!.dappName}</h3>
                            {!approvals ? <p className="small muted">Checking…</p> : approvals.length === 0 ? <p className="small muted">None found in recent history.</p> : (
                              <ul className="small">
                                {approvals.map((a) => {
                                  const link = txLink(a.chain, a.txHash);
                                  return (
                                    <li key={`${a.chain}${a.tokenAddress}${a.spender}`}>
                                      <span className={a.status === "live" ? "tag bad" : "tag"}>{a.status}</span>{" "}
                                      {a.unlimited ? "Unlimited" : a.allowance !== null ? a.allowance.toLocaleString(undefined, { maximumFractionDigits: 2 }) : ""} {a.symbol} to <span className="mono">{short(a.spender)}</span>
                                      {a.status === "live" ? <> · {usd(a.atRiskUsd)} pullable</> : null} · given {ago(a.minedAt)}
                                      {link && !data!.sample ? <> · <a href={link} target="_blank" rel="noreferrer">transaction</a></> : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                            <h3>Why this score</h3>
                            <div className="parts">
                              {s.parts.map((p) => (
                                <Fragment key={p.factor}>
                                  <span>{FACTOR_LABEL[p.factor]} <span className="muted">· {p.note}</span></span>
                                  <div className="track"><i style={{ width: `${p.weight ? (p.points / p.weight) * 100 : 0}%` }} /></div>
                                  <b>{Math.round(p.points)}/{Math.round(p.weight)}</b>
                                </Fragment>
                              ))}
                            </div>
                            <h3>First message</h3>
                            <div className="draft">{message}</div>
                            <p style={{ marginTop: 10 }}>
                              <button className="btn small" onClick={() => copy(message, e.org)}>{copied === e.org ? "Copied" : "Copy message"}</button>
                            </p>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
