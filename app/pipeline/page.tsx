"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import type { Lead, Nudge, Stage } from "@/lib/bd/types";
import { api, usd } from "../_ui/client";
import { InfoTip, Icon, PageHead } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface Incident { alertId: string; dappName: string; status: string | null; createdAt: string | null; leads: number; contacted: number; replied: number; won: number }
interface Data {
  leads: Lead[]; nudges: Nudge[]; incidents: Incident[]; sample: boolean;
  webhook: { id: string | null; wallets: string[]; expiresAt: string | null; syncedAt: string | null; lastDeliveryAt: string | null; deliveries: number; error: string | null; callbackUrl: string | null };
}

const COLUMNS: { stage: Stage; label: string }[] = [
  { stage: "new", label: "To contact" }, { stage: "contacted", label: "Contacted" }, { stage: "replied", label: "Replied" }, { stage: "meeting", label: "Meeting" },
];
const NUDGE_TAG: Record<Nudge["kind"], string> = { incident: "tag bad", acted: "tag accent", due: "tag mid", quiet: "tag", new: "tag" };
const NUDGE_LABEL: Record<Nudge["kind"], string> = { incident: "Incident", acted: "They acted", due: "Follow-up due", quiet: "No reply", new: "Not contacted" };

function since(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

export default function PipelinePage() {
  return <Suspense><Pipeline /></Suspense>;
}

function Pipeline() {
  const incidentFilter = useSearchParams().get("incident");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>("/api/leads"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let live = true;
    api<Data>("/api/leads").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  async function patch(id: string, body: unknown) {
    try {
      await api(`/api/leads/${id}`, { method: "PATCH", body });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function syncWebhook() {
    setBusy(true);
    setError("");
    try {
      await api("/api/webhooks/subscription", { method: "POST" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  const leads = (data?.leads ?? []).filter((l) => !incidentFilter || l.alertId === incidentFilter);
  const closed = leads.filter((l) => l.stage === "won" || l.stage === "lost");
  const incident = data?.incidents.find((i) => i.alertId === incidentFilter);
  const wh = data?.webhook;
  const count = (s: Stage) => leads.filter((l) => l.stage === s).length;

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead
          eyebrow={incidentFilter ? <><Link href="/pipeline">Pipeline</Link><span aria-hidden>/</span><span>Incident</span></> : "Act"}
          title={incident ? `${incident.dappName} incident` : "Pipeline"}
          sub={incident ? `${incident.leads} added · ${incident.contacted} contacted · ${incident.replied} replied · ${incident.won} won` : "Everyone you've decided to reach, with what to do next first. A revoke or withdrawal right after your message is the best moment to follow up."}
        />
        {error && <p className="error" role="alert">{error}</p>}

        {data && data.leads.length === 0 && (
          <div className="panel empty">
            <div className="empty-icon" aria-hidden><Icon name="inbox" size={20} /></div>
            <h2>No leads yet</h2>
            <p>Add organisations from any app&apos;s exposure view, or protocol teams from Protocol leads.</p>
            <div className="row" style={{ justifyContent: "center" }}>
              <Link className="btn" href="/map">Open the map</Link>
              <Link className="btn ghost" href="/protocols">Protocol leads</Link>
            </div>
          </div>
        )}

        {data && data.leads.length > 0 && !incidentFilter && (
          <div className="stats">
            <div><b>{count("new")}</b><span>To contact</span></div>
            <div><b>{count("contacted")}</b><span>Awaiting reply</span></div>
            <div><b>{count("replied") + count("meeting")}</b><span>In conversation</span></div>
            <div><b>{count("won")}</b><span>Won</span></div>
          </div>
        )}

        {data && data.nudges.length > 0 && !incidentFilter && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Do next <span className="count">{data.nudges.length}</span></h2></div>
            <ul className="list">
              {data.nudges.slice(0, 12).map((n) => (
                <li key={n.leadId + n.key}>
                  <span className={NUDGE_TAG[n.kind]} style={{ minWidth: 112 }}>{NUDGE_LABEL[n.kind]}</span>
                  <Link className="grow" href={`/pipeline/${n.leadId}`} style={{ color: "var(--ink)", textDecoration: "none" }}>{n.text}</Link>
                  <button className="btn small quiet" onClick={() => patch(n.leadId, { action: "dismiss", key: n.key })}>Done</button>
                  <Link className="btn small ghost" href={`/pipeline/${n.leadId}`}>Open</Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {data && data.leads.length > 0 && (
          <div className="board" role="list" aria-label="Pipeline by stage">
            {COLUMNS.map((c) => {
              const items = leads.filter((l) => l.stage === c.stage);
              return (
                <section key={c.stage} className="col" role="listitem" aria-label={`${c.label}, ${items.length}`}>
                  <h3>{c.label} <span className="n">{items.length}</span></h3>
                  {items.length === 0 && <div className="col-empty">Nothing here</div>}
                  {items.map((l) => {
                    const last = l.events[0];
                    return (
                      <article key={l.id} className="card">
                        <Link href={`/pipeline/${l.id}`} className="card-title">{l.name}</Link>
                        <div className="small muted">{l.kind === "protocol" ? "Protocol team" : `${usd(l.exposedUsd)} in ${l.dappName}`}{l.alertId ? <> · <span style={{ color: "var(--crit)" }}>incident</span></> : ""}</div>
                        {last && <div className="small" style={{ marginTop: 6 }}>{last.type === "activity" ? <span style={{ color: "var(--accent)", fontWeight: 550 }}>{last.text}</span> : <span className="muted">{last.text.slice(0, 80)}</span>} <span className="muted">· {since(last.at)}</span></div>}
                        <label style={{ margin: 0 }}>
                          <span className="sr">Stage for {l.name}</span>
                          <select value={l.stage} onChange={(e) => patch(l.id, { action: "stage", stage: e.target.value })}>
                            {["new", "contacted", "replied", "meeting", "won", "lost"].map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </label>
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}
        {closed.length > 0 && (
          <p className="small muted">
            Closed: {closed.map((l, i) => <span key={l.id}>{i ? ", " : ""}<Link href={`/pipeline/${l.id}`}>{l.name}</Link> ({l.stage})</span>)}
          </p>
        )}

        {data && data.incidents.length > 0 && !incidentFilter && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Reach per incident <InfoTip label="What is reach per incident?"><b>What it shows</b><span>For each exploit alert, how many exposed organisations became leads, and how far they got.</span><b>The stages</b><span>Leads, then contacted, replied and won. Click an incident to see only its leads.</span></InfoTip></h2></div>
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Incident</th><th className="n">Leads</th><th className="n">Contacted</th><th className="n">Replied</th><th className="n">Won</th></tr></thead>
                <tbody>
                  {data.incidents.map((i) => (
                    <tr key={i.alertId}>
                      <td><Link className="name" href={`/pipeline?incident=${i.alertId}`}>{i.dappName}</Link><span className="sub2">{i.status ?? "alert removed"}{i.createdAt ? ` · ${since(i.createdAt)}` : ""}</span></td>
                      <td className="n" data-l="Leads">{i.leads}</td>
                      <td className="n" data-l="Contacted">{i.contacted}</td>
                      <td className="n" data-l="Replied">{i.replied}{i.contacted ? <span className="muted"> · {Math.round((i.replied / i.contacted) * 100)}%</span> : null}</td>
                      <td className="n" data-l="Won">{i.won}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data && !data.sample && wh && (
          <details className="fold">
            <summary>
              Live wallet activity
              {wh.id ? <span className="dotlabel ok">Watching {wh.wallets.length} wallet{wh.wallets.length === 1 ? "" : "s"}</span> : <span className="dotlabel">{wh.callbackUrl ? "Not synced" : "Needs a deployed address"}</span>}
            </summary>
            <div>
              <p className="small">
                A Zerion webhook calls this app when a watched wallet makes a transaction, so revokes and withdrawals show up on leads within minutes.
                {wh.id ? <> Active{wh.expiresAt ? ` until ${new Date(wh.expiresAt).toLocaleDateString()}` : ""}. {wh.deliveries} deliver{wh.deliveries === 1 ? "y" : "ies"}{wh.lastDeliveryAt ? `, last ${since(wh.lastDeliveryAt)}` : ""}.</> : null}
              </p>
              {wh.error && <p className="error small">Zerion said: {wh.error}</p>}
              <p className="small muted">
                The free plan allows one subscription of 5 wallets for 7 days, so Sync re-creates it with the wallets of your most recently active contacted leads. Run it after contacting someone new, and at least weekly. Zerion must approve the callback address for production keys.
                {wh.callbackUrl ? <> Callback: <span className="mono">{wh.callbackUrl}</span>.</> : <> Set <span className="mono">PUBLIC_URL</span> to the deployed address to turn it on; until then use Check activity on each lead.</>}
              </p>
              <button className="btn small" onClick={syncWebhook} disabled={busy || !wh.callbackUrl}>{busy ? "Syncing…" : "Sync watched wallets"}</button>
            </div>
          </details>
        )}
      </main>
    </>
  );
}
