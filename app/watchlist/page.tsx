"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WatchEntry } from "@/lib/radar/types";
import { api, savedToken, saveToken, short } from "../_ui/client";
import { InfoTip, PageHead } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface ListData { entries: WatchEntry[]; sample: boolean; storage: string }

export default function WatchlistPage() {
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const tokenRef = useRef<HTMLInputElement>(null);
  const [org, setOrg] = useState("");
  const [kind, setKind] = useState<"treasury" | "user">("treasury");
  const [addresses, setAddresses] = useState("");
  const [importing, setImporting] = useState<{ done: number; total: number; added: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await api<ListData>("/api/watchlist")); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    if (tokenRef.current) tokenRef.current.value = savedToken();
    let live = true;
    api<ListData>("/api/watchlist").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, WatchEntry[]>();
    for (const e of data?.entries ?? []) m.set(e.org, [...(m.get(e.org) ?? []), e]);
    return [...m.entries()];
  }, [data]);

  async function add(ev: React.FormEvent) {
    ev.preventDefault();
    setError(""); setNote(""); setBusy(true);
    try {
      const r = await api<{ added: number; skipped: number }>("/api/watchlist", { method: "POST", body: { org, kind, addresses } });
      setNote(`Added ${r.added} wallet${r.added === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} already watched` : ""}.`);
      setAddresses("");
      await load();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function importLlama() {
    setError(""); setNote("");
    let offset: number | null = 0;
    let added = 0;
    setImporting({ done: 0, total: 0, added: 0 });
    try {
      while (offset !== null) {
        const r: { added: number; next: number | null; total: number } = await api("/api/watchlist/import", { method: "POST", body: { offset, limit: 20 } });
        added += r.added;
        setImporting({ done: r.next ?? r.total, total: r.total, added });
        offset = r.next;
      }
      setNote(`Imported ${added} treasury wallets from DefiLlama's adapters.`);
    } catch (e) { setError((e as Error).message); }
    setImporting(null);
    await load();
  }

  async function remove(id: string) {
    setError("");
    try { await api(`/api/watchlist?id=${encodeURIComponent(id)}`, { method: "DELETE" }); await load(); } catch (e) { setError((e as Error).message); }
  }

  const realCount = data?.entries.filter((e) => e.source !== "sample").length ?? 0;

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead eyebrow="Data" title="Watchlist" sub={data ? `${data.entries.length} wallets · ${groups.length} organisations · stored in ${data.storage}${data.sample && !realCount ? " · sample list until you add your own" : ""}` : "The wallets Fault Lines watches, grouped by organisation."}>
          <button className="btn" onClick={importLlama} disabled={!!importing}>{importing ? "Importing…" : "Import from DefiLlama"}</button>
        </PageHead>
        {error && <p className="error" role="alert">{error}</p>}
        {note && <p role="status">{note}</p>}

        {importing && (
          <div className="panel" role="status" aria-live="polite">
            <div className="row"><b className="grow small">Importing DefiLlama treasuries</b><span className="small muted">{importing.done} of {importing.total || "…"} adapters · {importing.added} wallets added</span></div>
            <div className="progress"><i style={{ width: `${importing.total ? (importing.done / importing.total) * 100 : 5}%` }} /></div>
          </div>
        )}

        <div className="grid2">
        <form className="panel" onSubmit={add}>
          <h2>Add wallets by hand</h2>
          <div className="field"><label htmlFor="org">Organisation</label><input id="org" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Example DAO" required /></div>
          <div className="field">
            <label htmlFor="kind">Kind</label>
            <select id="kind" value={kind} onChange={(e) => setKind(e.target.value as "treasury" | "user")}>
              <option value="treasury">Treasury (DAO, protocol, fund)</option>
              <option value="user">User (opted in to alerts)</option>
            </select>
          </div>
          <div className="field"><label htmlFor="addresses">Addresses</label><textarea id="addresses" rows={4} value={addresses} onChange={(e) => setAddresses(e.target.value)} placeholder="One or more 0x addresses, any separator" required /></div>
          <button className="btn" type="submit" disabled={busy}>Add to watchlist</button>
        </form>
        <div className="panel">
          <h2 className="with-tip">Access token
            <InfoTip label="What is the access token?">
              <b>What it is</b>
              <span>A password for changes: adding or importing wallets, removing them, and running scans. Looking around the app doesn&apos;t need it.</span>
              <b>Where to find it</b>
              <span>Ask whoever runs this app. They set it as <code>FAULT_LINES_TOKEN</code> in the host&apos;s settings (on Vercel: Project → Settings → Environment Variables).</span>
              <b>Running your own copy?</b>
              <span>Pick any long random string and put it in <code>FAULT_LINES_TOKEN</code> in your <code>.env</code> file or host settings, then enter the same value here.</span>
              <b>Where it&apos;s kept</b>
              <span>Only in this browser. It&apos;s sent with each change and never shown again.</span>
            </InfoTip>
          </h2>
          <p className="small muted">Only needed to change the watchlist or run scans. Hover the info icon for where to get it.</p>
          <div className="row">
            <input ref={tokenRef} className="grow" style={{ width: "auto" }} type="password" aria-label="Access token" placeholder="Access token" autoComplete="off" />
            <button className="btn ghost" onClick={() => { const t = tokenRef.current?.value.trim() ?? ""; saveToken(t); setNote(t ? "Token saved in this browser." : "Token cleared."); }}>Save</button>
          </div>
          <p className="small muted" style={{ marginTop: 14, marginBottom: 0 }}>Import reads the treasury wallets in DefiLlama&apos;s open-source adapters (about 120 protocols), up to 5 each. Wallets already listed are skipped.</p>
        </div>
        </div>

        {groups.length > 0 && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">On the list <span className="count">{data?.entries.length}</span></h2></div>
            <div className="scroll">
            <table className="stack">
              <thead><tr><th>Organisation</th><th>Wallet</th><th>Kind</th><th>Source</th><th /></tr></thead>
              <tbody>
                {groups.flatMap(([name, list]) => list.map((e, i) => (
                  <tr key={e.id}>
                    <td>{i === 0 ? <span className="name">{name}</span> : null}</td>
                    <td data-l="Wallet"><Link className="mono" href={`/wallet/${e.address}`}>{short(e.address)}</Link></td>
                    <td data-l="Kind">{e.kind}</td>
                    <td className="small muted" data-l="Source">{e.source}</td>
                    <td className="go">{e.source !== "sample" && <button className="btn small quiet" onClick={() => remove(e.id)} aria-label={`Remove ${short(e.address)} of ${name}`} title="Remove">✕</button>}</td>
                  </tr>
                )))}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
