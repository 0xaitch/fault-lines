"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { ago, api, usd } from "../_ui/client";
import { SampleBanner } from "../_ui/sample-banner";

interface Lead {
  dappId: string; dappName: string; risk: number | null; label: string; partial: boolean; priority: number; watched: { valueUsd: number; orgs: number };
  checkedAt: string; headline: string; audits: number | null; hacks: number; contracts: number; opener: string;
}
const RISK: Record<string, string> = { high: "tag bad", medium: "tag mid", low: "tag ok", unknown: "tag" };

export default function ProtocolsPage() {
  const [data, setData] = useState<{ leads: Lead[]; sample: boolean } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [showLow, setShowLow] = useState(false);
  const [inPipeline, setInPipeline] = useState<Record<string, string>>({});

  async function addLead(l: Lead) {
    try {
      const r = await api<{ lead: { id: string } }>("/api/leads", { method: "POST", body: { kind: "protocol", name: `${l.dappName} team`, dappId: l.dappId, dappName: l.dappName, wallets: [], exposedUsd: l.watched.valueUsd, message: l.opener } });
      setInPipeline((p) => ({ ...p, [l.dappId]: r.lead.id }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    let live = true;
    api<{ leads: Lead[]; sample: boolean }>("/api/protocols").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard blocked */ }
  }

  const leads = (data?.leads ?? []).filter((l) => showLow || l.label === "high" || l.label === "medium");
  const hidden = (data?.leads.length ?? 0) - leads.length;

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <h1>Protocol leads</h1>
        <p className="lede">Protocols whose setup puts other teams&apos; money at risk: a single key that can swap the code, a fresh upgrade, no audits, a past hack. Ranked by that risk, weighted by how much watched money sits in them. Each comes with a first message to the protocol&apos;s own team.</p>
        {error && <p className="error" role="alert">{error}</p>}
        {data && data.leads.length === 0 && (
          <div className="panel empty">
            <p className="muted" style={{ margin: "0 auto 14px" }}>No protocols checked yet. Run <b>Check protocol security</b> on the map, or check one app from its drill.</p>
            <Link className="btn" href="/">Go to the map</Link>
          </div>
        )}
        {data && data.leads.length > 0 && (
          <div className="panel scroll">
            <table className="stack">
              <thead><tr><th>Protocol</th><th>Risk</th><th>Watched money inside</th><th>Main finding</th><th /></tr></thead>
              <tbody>
                {leads.map((l) => {
                  const isOpen = open === l.dappId;
                  return (
                    <Fragment key={l.dappId}>
                      <tr className={isOpen ? "open" : undefined}>
                        <td><b>{l.dappName}</b><div className="small muted">checked {ago(l.checkedAt)} · {l.contracts} contract{l.contracts === 1 ? "" : "s"}</div></td>
                        <td data-l="Risk"><span className={RISK[l.label]}>{l.label}{l.risk !== null ? ` · ${l.risk}` : ""}</span>{l.partial && l.risk !== null && <div className="small muted">track record only</div>}</td>
                        <td className="n" data-l="Watched money">{l.watched.valueUsd ? <>{usd(l.watched.valueUsd)} <span className="muted small">· {l.watched.orgs} org{l.watched.orgs === 1 ? "" : "s"}</span></> : <span className="muted">not on the map</span>}</td>
                        <td className="small" data-l="Main finding">{l.headline}{l.hacks ? <div className="warn">{l.hacks} past hack{l.hacks > 1 ? "s" : ""}</div> : null}{l.audits === 0 ? <div className="warn">no audits listed</div> : null}</td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn small ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.dappId)}>{isOpen ? "Close" : "Message"}</button>
                            <Link className="btn small ghost" href={`/drill/${encodeURIComponent(l.dappId)}#security`}>Details</Link>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="open">
                          <td colSpan={5}>
                            <h3>First message to the {l.dappName} team</h3>
                            <div className="draft">{l.opener}</div>
                            <p style={{ marginTop: 10 }}>
                              <button className="btn small" onClick={() => copy(l.opener, l.dappId)}>{copied === l.dappId ? "Copied" : "Copy message"}</button>{" "}
                              {inPipeline[l.dappId] ? <Link className="btn small ghost" href={`/pipeline/${inPipeline[l.dappId]}`}>In pipeline →</Link> : <button className="btn small ghost" onClick={() => addLead(l)}>Add to pipeline</button>}
                            </p>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {hidden > 0 && <p className="small" style={{ marginTop: 10 }}><button className="btn small ghost" onClick={() => setShowLow(!showLow)}>{showLow ? "Hide low risk" : `Show ${hidden} low-risk protocol${hidden === 1 ? "" : "s"}`}</button></p>}
          </div>
        )}
        <p className="small muted">Risk 0–100 from who can upgrade the contracts (35), past hacks (20), recent upgrades (15), audits (15), time live (10) and verified source (5). What can&apos;t be read is left out, and the rest scaled up. Messages are drafts: check the finding before sending.</p>
      </main>
    </>
  );
}
