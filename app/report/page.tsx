"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Report } from "@/lib/showcase/report";
import { api } from "../_ui/client";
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
        <h1>Contagion report</h1>
        <p className="lede">A public snapshot of where treasury money sits, which apps many treasuries share, and how those apps are run. Publishing freezes today&apos;s data under a permanent link anyone can open, with a ready-made post to share it. Built from cached data: no Zerion requests.</p>
        {error && <p className="error" role="alert">{error}</p>}

        <div className="panel">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <div style={{ flex: "3 1 300px" }}>
              <label htmlFor="title">Title (optional)</label>
              <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={data?.report.title ?? "Treasury contagion report"} maxLength={140} />
            </div>
            <label className="row small" style={{ fontWeight: 400, margin: 0, gap: 6, flex: "1 1 200px" }}>
              <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} style={{ width: 18, height: 18 }} /> Name the treasuries
            </label>
            <button className="btn" onClick={publish} disabled={busy || !data}>{busy ? "Publishing…" : "Publish snapshot"}</button>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>Treasuries are numbered by default. The wallets are public, but naming who is exposed where in a public report is a choice worth making on purpose. Check Zerion&apos;s developer terms before publishing Zerion data.</p>
        </div>

        {data && data.published.length > 0 && (
          <div className="panel">
            <h2>Published</h2>
            <ul className="flags">
              {data.published.map((p) => (
                <li key={p.id}>
                  <div className="row">
                    <span className="grow"><Link href={`/r/${p.id}`}><b>{p.title}</b></Link> <span className="small muted">· {new Date(p.createdAt).toLocaleString()}{p.anonymised ? " · numbered" : " · named"}</span></span>
                    <button className="btn small" onClick={() => copy(p.post, p.id)}>{copied === p.id ? "Copied" : "Copy post"}</button>
                    <button className="btn small ghost" onClick={() => unpublish(p.id)}>Take down</button>
                  </div>
                  {!p.url && <p className="small muted" style={{ margin: "4px 0 0" }}>Set PUBLIC_URL to put the full link in the post.</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {data && (
          <>
            <h2>Preview</h2>
            <div className="panel"><ReportView r={data.report} /></div>
            <h3>Post to share it</h3>
            <div className="draft" style={{ whiteSpace: "pre-wrap" }}>{data.post}</div>
            <p style={{ marginTop: 8 }}><button className="btn small" onClick={() => copy(data.post, "preview")}>{copied === "preview" ? "Copied" : "Copy post"}</button></p>
          </>
        )}
      </main>
    </>
  );
}
