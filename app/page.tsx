"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MapRow } from "@/lib/radar/types";
import { ago, api, pct, usd } from "./_ui/client";
import { SampleBanner } from "./_ui/sample-banner";

interface MapData {
  rows: MapRow[]; health: Record<string, { level: string; note: string }>; security: Record<string, { risk: number | null; label: string; partial: boolean; checkedAt: string }>; wallets: number; orgs: number; scanned: number; watchedUsd: number; inAppsUsd: number; oldest: string | null; sample: boolean;
  quota: { tier: string | null; dayLimit: number | null; dayRemaining: number | null; advancedLimit: number | null; advancedRemaining: number | null; resetsInSec: number | null; seenAt: string } | null;
}

const RISK: Record<string, string> = { high: "tag bad", medium: "tag mid", low: "tag ok", unknown: "tag" };

const HEALTH: Record<string, { label: string; cls: string }> = {
  ok: { label: "steady", cls: "tag ok" }, watch: { label: "watch", cls: "tag mid" },
  suspected: { label: "suspected exploit", cls: "tag bad" }, confirmed: { label: "hacked", cls: "tag bad" },
};

/** "124 of 300 Zerion requests left today (demo tier), resets in about 13 hours" */
function quotaLine(q: NonNullable<MapData["quota"]>): string {
  const left = q.resetsInSec === null ? null : q.resetsInSec - (Date.now() - Date.parse(q.seenAt)) / 1000;
  const reset = left === null ? "" : left <= 0 ? ", reset since" : left < 3600 ? `, resets in ${Math.ceil(left / 60)} minutes` : `, resets in about ${Math.round(left / 3600)} hours`;
  const adv = q.advancedLimit !== null ? ` App positions: ${q.advancedRemaining ?? "?"} of ${q.advancedLimit} left, 1 per wallet scanned.` : "";
  return `Zerion${q.tier ? ` ${q.tier} tier` : ""}: ${q.dayRemaining ?? "?"} of ${q.dayLimit ?? "?"} requests left today${reset}.${adv} Wallets scanned in the last day cost nothing.`;
}

export default function MapPage() {
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [filter, setFilter] = useState("");
  const [sec, setSec] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<MapData>("/api/map"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let live = true;
    api<MapData>("/api/map").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  async function runScan(force: boolean) {
    setError("");
    let offset: number | null = 0;
    let failed = 0;
    setScan({ done: 0, total: data?.wallets ?? 0, failed: 0 });
    try {
      while (offset !== null) {
        const r: { next: number | null; total: number; errors: unknown[] } = await api("/api/scan", { method: "POST", body: { offset, size: 5, force } });
        failed += r.errors.length;
        const done: number = r.next ?? r.total;
        setScan({ done, total: r.total, failed });
        offset = r.next;
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setScan(null);
    await load();
  }

  // check protocol security for the top apps, two at a time, until none are due
  async function runSecurity() {
    setError("");
    let done = 0;
    setSec({ done: 0, total: 0 });
    try {
      for (;;) {
        const r: { checked: unknown[]; remaining: number } = await api("/api/security/run", { method: "POST", body: { top: 20, size: 2 } });
        done += r.checked.length;
        setSec({ done, total: done + r.remaining });
        if (!r.checked.length || r.remaining === 0) break;
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setSec(null);
    await load();
  }

  const rows = (data?.rows ?? []).filter((r) => !filter || r.dappName.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <h1>Exposure map</h1>
        <p className="lede">Where the money on your watchlist sits, app by app. Pick any app and drill: who would be hurt if it broke right now, and who can still be drained.</p>

        {data && (
          <div className="stats">
            <div><b>{usd(data.watchedUsd)}</b><span>watched</span></div>
            <div><b>{usd(data.inAppsUsd)}</b><span>inside apps</span></div>
            <div><b>{data.orgs}</b><span>organisations</span></div>
            <div><b>{data.scanned} / {data.wallets}</b><span>wallets scanned</span></div>
            <div><b>{data.oldest ? ago(data.oldest) : "never"}</b><span>oldest scan</span></div>
          </div>
        )}

        <div className="row" style={{ marginBottom: 16 }}>
          <button className="btn" onClick={() => runScan(false)} disabled={!!scan || !data?.wallets}>Scan watchlist</button>
          <button className="btn ghost" onClick={() => runScan(true)} disabled={!!scan || !data?.wallets}>Rescan everything</button>
          <button className="btn ghost" onClick={runSecurity} disabled={!!sec || !!scan || !data?.rows.length}>{sec ? `Checking security ${sec.done}${sec.total ? ` of ${sec.total}` : ""}…` : "Check protocol security"}</button>
          <span className="small muted">Scans are cached for a day. A scan reads each wallet&apos;s total and its positions inside apps from Zerion.</span>
        </div>
        {data?.quota && <p className="small muted">{quotaLine(data.quota)}</p>}
        {scan && (
          <div role="status" aria-live="polite">
            <div className="progress"><i style={{ width: `${scan.total ? (scan.done / scan.total) * 100 : 0}%` }} /></div>
            <p className="small">Scanned {scan.done} of {scan.total} wallets{scan.failed ? `, ${scan.failed} failed (see server log)` : ""}.</p>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}

        {data && !data.wallets && (
          <div className="panel empty">
            <h2>Your watchlist is empty</h2>
            <p className="muted" style={{ margin: "0 auto 14px" }}>Add treasury wallets by hand, or import the ones DefiLlama tracks.</p>
            <Link className="btn" href="/watchlist">Set up the watchlist</Link>
          </div>
        )}

        {data && data.wallets > 0 && (
          <div className="panel">
            <div className="row" style={{ marginBottom: 10 }}>
              <h2 className="grow" style={{ margin: 0 }}>Apps by watched money</h2>
              <div style={{ width: 260 }}>
                <label htmlFor="filter" className="small muted" style={{ fontWeight: 400 }}>Filter apps</label>
                <input id="filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Aave, Morpho…" />
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="muted">{data.scanned ? "No app positions found in the scanned wallets." : "Nothing scanned yet. Run a scan to fill the map."}</p>
            ) : (
              <div className="scroll">
                <table className="stack">
                  <thead><tr><th>App</th><th>Health</th><th>Protocol risk</th><th>Watched money</th><th>Wallets</th><th>Biggest share</th><th>Chains</th><th /></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.dappId}>
                        <td><b>{r.dappName}</b></td>
                        <td data-l="Health">{data.health[r.dappId] ? <Link href="/alerts" className={HEALTH[data.health[r.dappId].level]?.cls ?? "tag"} title={data.health[r.dappId].note} style={{ textDecoration: "none" }}>{HEALTH[data.health[r.dappId].level]?.label ?? data.health[r.dappId].level}</Link> : <span className="muted small">not watched</span>}</td>
                        <td data-l="Protocol risk">{data.security[r.dappId] ? <Link href={`/drill/${encodeURIComponent(r.dappId)}#security`} className={RISK[data.security[r.dappId].label]} style={{ textDecoration: "none" }}>{data.security[r.dappId].label}{data.security[r.dappId].risk !== null ? ` · ${data.security[r.dappId].risk}` : ""}</Link> : <span className="muted small">not checked</span>}{data.security[r.dappId]?.partial && data.security[r.dappId].risk !== null && <div className="small muted">track record only</div>}</td>
                        <td className="n" data-l="Watched money">{usd(r.valueUsd)}</td>
                        <td className="n" data-l="Wallets">{r.wallets} <span className="muted small">· {r.orgs} org{r.orgs > 1 ? "s" : ""}</span></td>
                        <td data-l="Biggest share">{r.top ? <>{r.top.org} <span className={r.top.share >= 0.2 ? "tag bad" : "tag"}>{pct(r.top.share)}</span></> : "–"}</td>
                        <td className="small muted" data-l="Chains">{r.chains.join(", ")}</td>
                        <td><Link className="btn small" href={`/drill/${encodeURIComponent(r.dappId)}${["suspected", "confirmed"].includes(data.health[r.dappId]?.level) ? "?mode=incident" : ""}`}>{["suspected", "confirmed"].includes(data.health[r.dappId]?.level) ? "Incident drill" : "What-if drill"}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small muted" style={{ marginTop: 10 }}>Biggest share: the organisation with the largest part of its own watched money in that app. Loans are left out, since debt isn&apos;t money at risk. Health comes from the price checks and hack list on the <Link href="/alerts">Alerts</Link> page. Protocol risk (0–100) comes from who can upgrade the app&apos;s contracts, recent upgrades, audits and past hacks; checking it uses no Zerion requests.</p>
          </div>
        )}
      </main>
    </>
  );
}
