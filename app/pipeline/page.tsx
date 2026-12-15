"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import type { Lead, Nudge, Stage } from "@/lib/bd/types";
import { api, usd } from "../_ui/client";
import { SampleBanner } from "../_ui/sample-banner";

interface Incident { alertId: string; dappName: string; status: string | null; createdAt: string | null; leads: number; contacted: number; replied: number; won: number }
interface Data {
  leads: Lead[]; nudges: Nudge[]; incidents: Incident[]; sample: boolean;
  webhook: { id: string | null; wallets: string[]; expiresAt: string | null; syncedAt: string | null; lastDeliveryAt: string | null; deliveries: number; error: string | null; callbackUrl: string | null };
}

const COLUMNS: { stage: Stage; label: string }[] = [
  { stage: "new", label: "To contact" }, { stage: "contacted", label: "Contacted" }, { stage: "replied", label: "Replied" }, { stage: "meeting", label: "Meeting" },
];
const NUDGE_TAG: Record<Nudge["kind"], string> = { incident: "tag bad", acted: "tag mid", due: "tag", quiet: "tag", new: "tag" };
const NUDGE_LABEL: Record<Nudge["kind"], string> = { incident: "incident", acted: "they acted", due: "follow-up date", quiet: "no reply", new: "not contacted" };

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

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <h1>Pipeline</h1>
        <p className="lede">Everyone you&apos;ve decided to reach: organisations exposed to an app, and protocol teams. What to do next comes first, including the moments their wallets move: a revoke or a withdrawal right after your message is the best time to follow up.</p>
        {error && <p className="error" role="alert">{error}</p>}

        {data && data.leads.length === 0 && (
          <div className="panel empty">
            <p className="muted" style={{ margin: "0 auto 14px" }}>No leads yet. Add them from a drill (<b>Add to pipeline</b> on an organisation) or from <Link href="/protocols">Protocol leads</Link>.</p>
            <Link className="btn" href="/">Go to the map</Link>
          </div>
        )}

        {data && data.nudges.length > 0 && !incidentFilter && (
          <div className="panel">
            <h2>Do next</h2>
            <ul className="flags">
              {data.nudges.slice(0, 12).map((n) => (
                <li key={n.leadId + n.key} className="row">
                  <span className={NUDGE_TAG[n.kind]}>{NUDGE_LABEL[n.kind]}</span>
                  <span className="grow">{n.text}</span>
                  <Link className="btn small" href={`/pipeline/${n.leadId}`}>Open</Link>
                  <button className="btn small ghost" onClick={() => patch(n.leadId, { action: "dismiss", key: n.key })}>Done</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {incidentFilter && (
          <p className="small"><Link href="/pipeline">← Whole pipeline</Link>{incident ? <> · Leads from the <b>{incident.dappName}</b> incident: {incident.leads} added, {incident.contacted} contacted, {incident.replied} replied, {incident.won} won.</> : null}</p>
        )}

        {data && data.leads.length > 0 && (
          <div className="board" role="list" aria-label="Pipeline by stage">
            {COLUMNS.map((c) => {
              const items = leads.filter((l) => l.stage === c.stage);
              return (
                <section key={c.stage} className="col" role="listitem" aria-label={`${c.label}, ${items.length}`}>
                  <h3>{c.label} <span className="muted">{items.length}</span></h3>
                  {items.map((l) => {
                    const last = l.events[0];
                    return (
                      <article key={l.id} className="card">
                        <Link href={`/pipeline/${l.id}`} className="card-title">{l.name}</Link>
                        <div className="small muted">{l.kind === "protocol" ? "protocol team" : `${usd(l.exposedUsd)} in ${l.dappName}`}{l.alertId ? " · incident" : ""}</div>
                        {last && <div className="small" style={{ marginTop: 4 }}>{last.type === "activity" ? <span className="warn">{last.text}</span> : last.text.slice(0, 80)} <span className="muted">· {since(last.at)}</span></div>}
                        <label className="small muted" style={{ fontWeight: 400, marginTop: 6 }}>
                          <span className="sr">Stage for {l.name}</span>
                          <select value={l.stage} onChange={(e) => patch(l.id, { action: "stage", stage: e.target.value })} style={{ padding: "4px 8px", fontSize: 14 }}>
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
          <p className="small muted" style={{ marginTop: 12 }}>
            Closed: {closed.map((l, i) => <span key={l.id}>{i ? ", " : ""}<Link href={`/pipeline/${l.id}`}>{l.name}</Link> ({l.stage})</span>)}
          </p>
        )}

        {data && data.incidents.length > 0 && !incidentFilter && (
          <div className="panel" style={{ marginTop: 18 }}>
            <h2>Reach per incident</h2>
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Incident</th><th>Leads</th><th>Contacted</th><th>Replied</th><th>Won</th></tr></thead>
                <tbody>
                  {data.incidents.map((i) => (
                    <tr key={i.alertId}>
                      <td><Link href={`/pipeline?incident=${i.alertId}`}><b>{i.dappName}</b></Link><div className="small muted">{i.status ?? "alert removed"}{i.createdAt ? ` · ${since(i.createdAt)}` : ""}</div></td>
                      <td className="n" data-l="Leads">{i.leads}</td>
                      <td className="n" data-l="Contacted">{i.contacted}</td>
                      <td className="n" data-l="Replied">{i.replied}{i.contacted ? <span className="muted small"> · {Math.round((i.replied / i.contacted) * 100)}%</span> : null}</td>
                      <td className="n" data-l="Won">{i.won}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {data && !data.sample && wh && (
          <div className="panel" style={{ marginTop: 18 }}>
            <h2>Zerion webhook</h2>
            <p className="small">
              Zerion calls this app when a watched wallet makes a transaction, so revokes and withdrawals show up on leads within minutes.
              {wh.id ? <> Watching <b>{wh.wallets.length}</b> wallet{wh.wallets.length === 1 ? "" : "s"}{wh.expiresAt ? `, until ${new Date(wh.expiresAt).toLocaleDateString()}` : ""}. {wh.deliveries} deliver{wh.deliveries === 1 ? "y" : "ies"}{wh.lastDeliveryAt ? `, last ${since(wh.lastDeliveryAt)}` : ""}.</> : " Not set up."}
            </p>
            {wh.error && <p className="error small">Zerion said: {wh.error}</p>}
            <p className="small muted">
              Zerion&apos;s free plan allows one subscription of 5 wallets for 7 days, so <b>Sync</b> re-creates it with the wallets of your most recently active contacted leads. Run it again after contacting someone new, and at least weekly. Zerion must approve the callback address for production keys (ask in its dashboard).
              {wh.callbackUrl ? <> Callback: <span className="mono">{wh.callbackUrl}</span>.</> : <> Set <span className="mono">PUBLIC_URL</span> to the deployed address to turn it on; until then use <b>Check activity</b> on each lead.</>}
            </p>
            <button className="btn small" onClick={syncWebhook} disabled={busy || !wh.callbackUrl}>{busy ? "Syncing…" : "Sync watched wallets"}</button>
          </div>
        )}
      </main>
    </>
  );
}
