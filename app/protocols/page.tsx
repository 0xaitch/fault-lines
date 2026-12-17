"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { ago, api, usd } from "../_ui/client";
import { InfoTip, Empty, Explain, fromControl, Icon, PageHead, RiskBadge } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface Lead {
  dappId: string; dappName: string; risk: number | null; label: string; partial: boolean; priority: number; watched: { valueUsd: number; orgs: number };
  checkedAt: string; headline: string; audits: number | null; hacks: number; contracts: number; opener: string;
}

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
  const high = (data?.leads ?? []).filter((l) => l.label === "high").length;
  const inside = leads.reduce((n, l) => n + l.watched.valueUsd, 0);
  const toggle = (id: string) => setOpen(open === id ? null : id);

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead eyebrow="Act" title="Protocol leads" sub="Protocols whose setup puts other teams' money at risk, ranked by that risk and the watched money inside. Each comes with a first message to the protocol's team." />
        {error && <p className="error" role="alert">{error}</p>}

        {data && data.leads.length > 0 && (
          <div className="stats">
            <div><b>{leads.length}</b><span className="with-tip">Leads (medium or high risk) <InfoTip label="What is a protocol lead?"><b>What a lead is</b><span>A protocol whose own setup puts other teams’ money at risk, scored medium or high.</span><b>How risk is scored</b><span>0 to 100: who can change the code (35 points), hack record (20), audits (15), recent upgrades (15), time live (10) and unverified source (5). 55 and up is high, 30 to 54 medium.</span><b>What to do</b><span>Open a row for the findings and a first message to the protocol’s team.</span></InfoTip></span></div>
            <div className={high ? "crit" : undefined}><b>{high}</b><span>High risk</span></div>
            <div><b>{usd(inside)}</b><span>Watched money inside them</span></div>
          </div>
        )}

        {data && data.leads.length === 0 && (
          <Empty icon={<Icon name="shield" size={20} />} title="No protocols checked yet" action={<Link className="btn" href="/map">Go to the map</Link>}>
            Run Check protocol security on the map, or check one app from its page.
          </Empty>
        )}
        {data && data.leads.length > 0 && (
          <div className="panel flush">
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Protocol</th><th>Risk</th><th className="n">Watched money</th><th>Main finding</th><th aria-hidden /></tr></thead>
                <tbody>
                  {leads.map((l) => {
                    const isOpen = open === l.dappId;
                    return (
                      <Fragment key={l.dappId}>
                        <tr className={`click${isOpen ? " open" : ""}`} onClick={(e) => !fromControl(e) && toggle(l.dappId)}>
                          <td><span className="name">{l.dappName}</span><span className="sub2">checked {ago(l.checkedAt)}</span></td>
                          <td data-l="Risk"><RiskBadge label={l.label} risk={l.risk} partial={l.partial} /></td>
                          <td className="n" data-l="Watched money">{l.watched.valueUsd ? <>{usd(l.watched.valueUsd)}<span className="sub2">{l.watched.orgs} org{l.watched.orgs === 1 ? "" : "s"}</span></> : <span className="muted">not on the map</span>}</td>
                          <td data-l="Main finding" style={{ maxWidth: 420 }}>
                            <span className={l.contracts ? undefined : "muted"}>{l.contracts ? l.headline : "Contracts not read yet"}</span>
                            {(l.hacks > 0 || l.audits === 0) && (
                              <span className="chips">
                                {l.hacks > 0 && <span className={l.hacks >= 3 ? "chip bad" : "chip"}>{l.hacks} past hack{l.hacks > 1 ? "s" : ""}</span>}
                                {l.audits === 0 && <span className="chip bad">no audits listed</span>}
                              </span>
                            )}
                          </td>
                          <td className="go"><button className="chev" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} message for ${l.dappName}`} onClick={() => toggle(l.dappId)}>›</button></td>
                        </tr>
                        {isOpen && (
                          <tr className="detail">
                            <td colSpan={5}>
                              <div className="detail-grid">
                                <div className="wide">
                                  <div className="draft-head"><h3 style={{ fontSize: 13 }}>First message to the {l.dappName} team</h3></div>
                                  <div className="draft">{l.opener}</div>
                                  <div className="row" style={{ marginTop: 12 }}>
                                    <button className="btn small" onClick={() => copy(l.opener, l.dappId)}>{copied === l.dappId ? "Copied" : "Copy message"}</button>
                                    {inPipeline[l.dappId] ? <Link className="btn small ghost" href={`/pipeline/${inPipeline[l.dappId]}`}>In pipeline <Icon name="arrow" size={14} /></Link> : <button className="btn small ghost" onClick={() => addLead(l)}>Add to pipeline</button>}
                                    <Link className="btn small quiet" href={`/drill/${encodeURIComponent(l.dappId)}#security`}>Security details <Icon name="arrow" size={14} /></Link>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {hidden > 0 || showLow ? (
              <div className="panel-foot"><button className="btn quiet small" onClick={() => setShowLow(!showLow)}>{showLow ? "Hide low-risk protocols" : `Show ${hidden} low-risk protocol${hidden === 1 ? "" : "s"}`}</button></div>
            ) : null}
          </div>
        )}
        <Explain summary="How risk is scored">
          <p>Risk 0–100 from who can upgrade the contracts (35), past hacks (20), recent upgrades (15), audits (15), time live (10) and verified source (5). What can&apos;t be read is left out and the rest scaled up.</p>
          <p>An outlined badge is an estimate from track record alone, because the protocol&apos;s contracts weren&apos;t read. Those rank lower. Messages are drafts: check the finding before sending.</p>
        </Explain>
      </main>
    </>
  );
}
