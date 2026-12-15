"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WatchEntry } from "@/lib/radar/types";
import { api, savedToken, saveToken, short } from "../_ui/client";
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
        <h1>Watchlist</h1>
        <p className="lede">The wallets Fault Lines watches, grouped by organisation. Treasuries are DAO, protocol and fund wallets; users are wallets that opted in to alerts.</p>
        {data && <p className="small muted">{data.entries.length} wallets · {groups.length} organisations · stored in {data.storage}{data.sample && !realCount ? " · showing the sample list until you add your own" : ""}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {note && <p role="status">{note}</p>}

        <div className="panel" style={{ maxWidth: 720 }}>
          <h2>Access token</h2>
          <p className="small muted">Needed when the server sets FAULT_LINES_TOKEN (always in production). Saved in this browser only.</p>
          <div className="row">
            <input ref={tokenRef} className="grow" style={{ width: "auto" }} type="password" aria-label="Access token" placeholder="access token" autoComplete="off" />
            <button className="btn small" onClick={() => { const t = tokenRef.current?.value.trim() ?? ""; saveToken(t); setNote(t ? "Token saved in this browser." : "Token cleared."); }}>Save</button>
          </div>
        </div>

        <div className="panel" style={{ maxWidth: 720 }}>
          <h2>Import treasuries from DefiLlama</h2>
          <p className="small muted">Reads the treasury wallets listed in DefiLlama&apos;s open-source adapters (about 120 protocols), up to 5 wallets each. Wallets already on the list are skipped.</p>
          <button className="btn" onClick={importLlama} disabled={!!importing}>Import treasuries</button>
          {importing && (
            <div role="status" aria-live="polite">
              <div className="progress"><i style={{ width: `${importing.total ? (importing.done / importing.total) * 100 : 5}%` }} /></div>
              <p className="small">Read {importing.done} of {importing.total || "…"} adapters, {importing.added} wallets added.</p>
            </div>
          )}
        </div>

        <form className="panel" onSubmit={add} style={{ maxWidth: 720 }}>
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

        {groups.length > 0 && (
          <div className="panel scroll">
            <h2>On the list</h2>
            <table className="stack">
              <thead><tr><th>Organisation</th><th>Wallet</th><th>Kind</th><th>Source</th><th /></tr></thead>
              <tbody>
                {groups.flatMap(([name, list]) => list.map((e, i) => (
                  <tr key={e.id}>
                    <td>{i === 0 ? <b>{name}</b> : null}</td>
                    <td data-l="Wallet"><Link className="mono" href={`/wallet/${e.address}`}>{short(e.address)}</Link></td>
                    <td data-l="Kind">{e.kind}</td>
                    <td className="small muted" data-l="Source">{e.source}</td>
                    <td>{e.source !== "sample" && <button className="btn small ghost" onClick={() => remove(e.id)} aria-label={`Remove ${short(e.address)} of ${name}`}>Remove</button>}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
