"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Report } from "@/lib/showcase/report";
import { api } from "../_ui/client";
import { PageHead } from "../_ui/kit";
import { ReportView } from "../_ui/report-view";
import { SampleBanner } from "../_ui/sample-banner";

interface Published { id: string; title: string; createdAt: string; anonymised: boolean; url: string | null; post: string }
interface Data { report: Report; post: string; published: Published[] }

export default function ReportPage() {
  const [names, setNames] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let live = true;
    api<Data>(`/api/report${names ? "?names=1" : ""}`).then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [names]);

  async function reload() {
    setData(await api<Data>(`/api/report${names ? "?names=1" : ""}`));
  }
  async function publish() {
    if (names && !confirm("Publish with treasury names? Anyone with the link will see which treasury is exposed where.")) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/report", { method: "POST", body: { anonymise: !names, ...(title.trim() ? { title: title.trim() } : {}) } });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  async function unpublish(id: string) {
    if (!confirm("Take this report down? Its link will stop working.")) return;
    try {
      await api(`/api/report?id=${id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch { /* blocked */ }
  }

  return (
    <>
      <SampleBanner show={!!data?.report.sample} />
      <main>
        <PageHead eyebrow="Share" title="Contagion report" sub="A public snapshot of where treasury money sits and which apps many treasuries share. Publishing freezes today's data under a permanent link, with a post ready to share." />
        {error && <p className="error" role="alert">{error}</p>}

        <div className="panel">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div style={{ flex: "3 1 300px" }}>
              <label htmlFor="title">Title (optional)</label>
              <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={data?.report.title ?? "Treasury contagion report"} maxLength={140} />
            </div>
            <label className="check" style={{ flex: "1 1 180px", height: 36 }}>
              <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> Name the treasuries
            </label>
            <button className="btn" onClick={publish} disabled={busy || !data}>{busy ? "Publishing…" : "Publish snapshot"}</button>
          </div>
          <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>Treasuries are numbered by default. The wallets are public, but naming who is exposed where in a public report is a choice worth making on purpose. Check Zerion&apos;s developer terms before publishing Zerion data.</p>
        </div>

        {data && data.published.length > 0 && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Published <span className="count">{data.published.length}</span></h2></div>
            <ul className="list">
              {data.published.map((p) => (
                <li key={p.id} style={{ display: "block" }}>
                  <div className="row">
                    <span className="grow"><Link href={`/r/${p.id}`}><b>{p.title}</b></Link> <span className="small muted">· {new Date(p.createdAt).toLocaleString()}{p.anonymised ? " · numbered" : " · named"}</span></span>
                    <button className="btn small ghost" onClick={() => copy(p.post, p.id)}>{copied === p.id ? "Copied" : "Copy post"}</button>
                    <button className="btn small quiet" onClick={() => unpublish(p.id)}>Take down</button>
                  </div>
                  {!p.url && <p className="small muted" style={{ margin: "4px 0 0" }}>Set PUBLIC_URL to put the full link in the post.</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {data && (
          <>
            <div className="section-title"><h2>Preview</h2><span>what readers will see</span></div>
            <div className="panel" style={{ padding: "40px clamp(16px, 4vw, 48px)" }}><ReportView r={data.report} /></div>
            <div className="section-title"><h2>Post to share it</h2></div>
            <div className="draft">{data.post}</div>
            <p style={{ marginTop: 12 }}><button className="btn small" onClick={() => copy(data.post, "preview")}>{copied === "preview" ? "Copied" : "Copy post"}</button></p>
          </>
        )}
      </main>
    </>
  );
}
