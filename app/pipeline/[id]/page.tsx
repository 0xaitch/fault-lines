"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Lead, Nudge, Stage } from "@/lib/bd/types";
import { api, short, txLink, usd } from "../../_ui/client";
import { PageHead } from "../../_ui/kit";

const STAGES: Stage[] = ["new", "contacted", "replied", "meeting", "won", "lost"];
const EVENT_LABEL: Record<Lead["events"][number]["type"], string> = { created: "Added", stage: "Stage", message: "Sent", reply: "Reply", note: "Note", activity: "On-chain" };

export default function LeadPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [lead, setLead] = useState<Lead | null>(null);
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [kind, setKind] = useState<"reply" | "note">("reply");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api<{ lead: Lead; nudges: Nudge[] }>(`/api/leads/${id}`).then(
      (d) => { if (live) { setLead(d.lead); setNudges(d.nudges); } },
      (e: Error) => live && setError(e.message),
    );
    return () => { live = false; };
  }, [id]);

  async function patch(body: unknown, what = "save") {
    setBusy(what);
    setError("");
    try {
      const d = await api<{ lead: Lead; nudges: Nudge[] }>(`/api/leads/${id}`, { method: "PATCH", body });
      setLead(d.lead);
      setNudges(d.nudges);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }
  async function checkActivity() {
    setBusy("activity");
    setError("");
    try {
      const d = await api<{ lead: Lead; nudges: Nudge[]; added: number; zerionCalls: number }>(`/api/leads/${id}/activity`, { method: "POST" });
      setLead(d.lead);
      setNudges(d.nudges);
      if (!d.added) setError(`No new activity (${d.zerionCalls} Zerion request${d.zerionCalls === 1 ? "" : "s"}).`);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  }
  async function remove() {
    if (!confirm(`Delete ${lead?.name} from the pipeline?`)) return;
    try {
      await api(`/api/leads/${id}`, { method: "DELETE" });
      router.push("/pipeline");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!lead) return <main>{error ? <p className="error" role="alert">{error}</p> : <p className="muted">Loading…</p>}</main>;
  const message = draft ?? lead.message;
  const sent = lead.events.some((e) => e.type === "message");

  return (
    <main>
      <PageHead
        eyebrow={<><Link href="/pipeline">Pipeline</Link><span aria-hidden>/</span><span>{lead.kind === "protocol" ? "Protocol team" : "Organisation"}</span></>}
        title={lead.name}
        sub={<>{lead.kind === "protocol" ? `${lead.dappName}'s team` : `${usd(lead.exposedUsd)} in ${lead.dappName}`}{lead.alertId ? " · raised by an incident" : ""} · <Link href={`/drill/${encodeURIComponent(lead.dappId)}${lead.alertId ? "?mode=incident" : ""}`}>exposure view</Link></>}
      >
        <div style={{ width: 170 }}>
          <label htmlFor="stage" className="sr">Stage</label>
          <select id="stage" value={lead.stage} onChange={(e) => patch({ action: "stage", stage: e.target.value }, "stage")}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>
        </div>
      </PageHead>
      {error && <p className="error" role="alert">{error}</p>}

      {nudges.length > 0 && (
        <div className="panel flush" style={{ borderColor: "color-mix(in oklab, var(--accent) 45%, transparent)" }}>
          <ul className="list">
            {nudges.map((n) => (
              <li key={n.key}><span className="tag accent">Do next</span><span className="grow">{n.text}</span><button className="btn small quiet" onClick={() => patch({ action: "dismiss", key: n.key }, "dismiss")}>Done</button></li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <div className="row">
          <div style={{ flex: "2 1 260px" }}>
            <label htmlFor="contact">Contact</label>
            <input id="contact" defaultValue={lead.contact} placeholder="Telegram handle, email, forum…" onBlur={(e) => e.target.value !== lead.contact && patch({ action: "edit", contact: e.target.value }, "contact")} />
          </div>
          <div style={{ flex: "1 1 170px" }}>
            <label htmlFor="follow">Follow up on</label>
            <input id="follow" type="date" value={lead.followUpAt?.slice(0, 10) ?? ""} onChange={(e) => patch({ action: "edit", followUpAt: e.target.value ? `${e.target.value}T09:00:00.000Z` : null }, "follow")} />
          </div>
        </div>
        <h3 style={{ marginTop: 14 }}>{sent ? "Message" : "Message to send"}</h3>
        <label htmlFor="msg" className="sr">Message</label>
        <textarea id="msg" rows={5} value={message} onChange={(e) => setDraft(e.target.value)} />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ } }}>{copied ? "Copied" : "Copy"}</button>
          <button className="btn small ghost" disabled={!message.trim() || !!busy} onClick={async () => { if (await patch({ action: "sent", message }, "sent")) setDraft(null); }}>{sent ? "Log another message sent" : "Mark as sent"}</button>
          {draft !== null && draft !== lead.message && <button className="btn small ghost" onClick={async () => { if (await patch({ action: "edit", message: draft }, "edit")) setDraft(null); }}>Save draft</button>}
        </div>
      </div>

      <div className="panel">
        <h3>Log a reply or note</h3>
        <div className="row" role="radiogroup" aria-label="What to log" style={{ marginBottom: 8 }}>
          {(["reply", "note"] as const).map((k) => (
            <label key={k} className="check">
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {k === "reply" ? "Their reply" : "My note"}
            </label>
          ))}
        </div>
        <label htmlFor="note" className="sr">Text</label>
        <textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "reply" ? "Paste or summarise what they said" : "Anything worth remembering"} />
        <p style={{ marginTop: 8 }}><button className="btn small" disabled={!note.trim() || !!busy} onClick={async () => { if (await patch({ action: kind, text: note }, kind)) setNote(""); }}>Log {kind}</button></p>
      </div>

      {lead.kind === "org" && lead.wallets.length > 0 && (
        <div className="panel">
          <div className="row">
            <h3 className="grow" style={{ margin: 0 }}>Wallet activity</h3>
            <button className="btn small ghost" onClick={checkActivity} disabled={!!busy}>{busy === "activity" ? "Checking…" : "Check activity"}</button>
          </div>
          <p className="small muted" style={{ marginTop: 6 }}>
            Revokes, withdrawals from {lead.dappName}, other moves through it, and transfers over $50K out of {lead.wallets.length === 1 ? "this wallet" : "these wallets"} since {lead.contactedAt ? "first contact" : "the lead was added"}. A check costs one Zerion request per wallet (up to 5); the webhook on the Pipeline page does it automatically.
            {lead.activityCheckedAt ? ` Last checked ${new Date(lead.activityCheckedAt).toLocaleString()}.` : ""}
          </p>
          <p className="small">{lead.wallets.map((w, i) => <span key={w}>{i ? ", " : ""}<Link className="mono" href={`/wallet/${w}`}>{short(w)}</Link></span>)}</p>
        </div>
      )}

      <div className="panel">
        <h3>Timeline</h3>
        <ul className="flags small">
          {lead.events.map((e, i) => {
            const link = e.tx && e.chain ? txLink(e.chain, e.tx) : null;
            return (
              <li key={i}>
                <b>{EVENT_LABEL[e.type]}</b> <span className="muted">· {new Date(e.at).toLocaleString()}{e.via === "webhook" ? " · via Zerion webhook" : ""}</span>
                <div style={{ whiteSpace: "pre-wrap" }} className={e.type === "activity" ? "warn" : undefined}>{e.text}{link ? <> · <a href={link} target="_blank" rel="noreferrer">transaction</a></> : null}</div>
              </li>
            );
          })}
        </ul>
      </div>
      <p><button className="btn small quiet" onClick={remove} style={{ color: "var(--crit)" }}>Delete lead</button></p>
    </main>
  );
}
