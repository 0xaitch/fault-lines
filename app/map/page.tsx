"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { MapRow } from "@/lib/radar/types";
import { ago, api, pct, usd } from "../_ui/client";
import { InfoTip, Distribution, Empty, Explain, fromControl, HealthBadge, Icon, PageHead, RiskBadge } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface MapData {
  rows: MapRow[]; health: Record<string, { level: string; note: string }>; security: Record<string, { risk: number | null; label: string; partial: boolean; checkedAt: string }>; wallets: number; orgs: number; scanned: number; watchedUsd: number; inAppsUsd: number; oldest: string | null; sample: boolean;
  quota: { tier: string | null; dayLimit: number | null; dayRemaining: number | null; advancedLimit: number | null; advancedRemaining: number | null; resetsInSec: number | null; seenAt: string } | null;
}

const INCIDENT = ["suspected", "confirmed"];
const RISK_PARTS = [
  { key: "high", label: "High risk", color: "var(--crit)" }, { key: "medium", label: "Medium", color: "var(--warn)" },
  { key: "low", label: "Low", color: "var(--ok)" }, { key: "none", label: "Not rated", color: "var(--faint)" },
];

/** "124 of 300 Zerion requests left today (demo tier), resets in about 13 hours" */
function quotaLine(q: NonNullable<MapData["quota"]>): string {
  const left = q.resetsInSec === null ? null : q.resetsInSec - (Date.now() - Date.parse(q.seenAt)) / 1000;
  const reset = left === null ? "" : left <= 0 ? ", reset since" : left < 3600 ? `, resets in ${Math.ceil(left / 60)} minutes` : `, resets in about ${Math.round(left / 3600)} hours`;
  const adv = q.advancedLimit !== null ? ` App positions: ${q.advancedRemaining ?? "?"} of ${q.advancedLimit} left, 1 per wallet scanned.` : "";
  return `Zerion${q.tier ? ` ${q.tier} tier` : ""}: ${q.dayRemaining ?? "?"} of ${q.dayLimit ?? "?"} requests left today${reset}.${adv} Wallets scanned in the last day cost nothing.`;
}

export default function MapPage() {
  const router = useRouter();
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

  const all = data?.rows ?? [];
  const rows = all.filter((r) => !filter || r.dappName.toLowerCase().includes(filter.toLowerCase()));
  const max = Math.max(1, ...all.map((r) => r.valueUsd));
  const href = (id: string) => `/drill/${encodeURIComponent(id)}${INCIDENT.includes(data?.health[id]?.level ?? "") ? "?mode=incident" : ""}`;

  // what needs attention, before any table
  const incidents = all.filter((r) => INCIDENT.includes(data?.health[r.dappId]?.level ?? ""));
  const risky = all.filter((r) => data?.security[r.dappId]?.label === "high");
  const riskyUsd = risky.reduce((n, r) => n + r.valueUsd, 0);
  const busy = !!scan || !!sec;

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead eyebrow="Monitor" title="Exposure map" sub="Where watched treasury money sits, app by app. Open an app to see who would be hurt if it broke, and who can still be drained.">
          {data?.quota && <span className="small muted" title={quotaLine(data.quota)}>{data.quota.dayRemaining ?? "?"} / {data.quota.dayLimit ?? "?"} Zerion requests left</span>}
          <button className="btn ghost" onClick={runSecurity} disabled={busy || !all.length}>{sec ? `Checking ${sec.done}${sec.total ? ` / ${sec.total}` : ""}…` : "Check protocol security"}</button>
          <button className="btn" onClick={() => runScan(false)} disabled={busy || !data?.wallets}><Icon name="scan" />{scan ? "Scanning…" : "Scan watchlist"}</button>
        </PageHead>

        {data && (
          <div className="stats">
            <div><b>{usd(data.watchedUsd)}</b><span>Watched</span></div>
            <div><b>{usd(data.inAppsUsd)}</b><span>Inside DeFi apps{data.watchedUsd ? ` · ${pct(data.inAppsUsd / data.watchedUsd)}` : ""}</span></div>
            <div><b>{data.orgs}</b><span>Organisations · {data.wallets} wallets</span></div>
            <div><b>{data.scanned === data.wallets ? "All" : `${data.scanned} / ${data.wallets}`}</b><span>Scanned{data.oldest ? ` · oldest ${ago(data.oldest)}` : ""}</span></div>
          </div>
        )}

        {data && all.length > 0 && (
          <div className="panel">
            <Distribution label="Money inside apps, by protocol risk" total={usd(data.inAppsUsd)} parts={RISK_PARTS.map((p) => {
              const v = all.filter((r) => (data.security[r.dappId]?.label ?? "none") === p.key || (p.key === "none" && data.security[r.dappId]?.label === "unknown")).reduce((n, r) => n + r.valueUsd, 0);
              return { ...p, value: v, shown: usd(v) };
            })} />
          </div>
        )}

        {scan && (
          <div className="panel" role="status" aria-live="polite">
            <div className="row"><b className="grow small">Scanning wallets</b><span className="small muted">{scan.done} of {scan.total}{scan.failed ? ` · ${scan.failed} failed` : ""}</span></div>
            <div className="progress"><i style={{ width: `${scan.total ? (scan.done / scan.total) * 100 : 0}%` }} /></div>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}

        {incidents.map((r) => (
          <div key={r.dappId} className="callout crit" role="alert">
            <span className="tag bad">{data!.health[r.dappId].level === "confirmed" ? "Hacked" : "Suspected exploit"}</span>
            <p className="grow"><b>{r.dappName}</b> holds {usd(r.valueUsd)} of watched money across {r.orgs} organisation{r.orgs === 1 ? "" : "s"}. <span className="muted">{data!.health[r.dappId].note}</span></p>
            <Link className="btn small" href={href(r.dappId)}>Who is exposed <Icon name="arrow" size={14} /></Link>
          </div>
        ))}
        {!incidents.length && risky.length > 0 && (
          <div className="callout">
            <span className="tag mid">Attention</span>
            <p className="grow"><b>{usd(riskyUsd)}</b> sits in {risky.length} app{risky.length === 1 ? "" : "s"} rated high risk: {risky.slice(0, 3).map((r) => r.dappName).join(", ")}{risky.length > 3 ? "…" : ""}.</p>
            <Link className="btn small ghost" href="/protocols">Protocol leads</Link>
          </div>
        )}

        {data && !data.wallets && (
          <Empty icon={<Icon name="list" size={20} />} title="Your watchlist is empty" action={<Link className="btn" href="/watchlist">Set up the watchlist</Link>}>
            Add treasury wallets by hand, or import the ones DefiLlama tracks.
          </Empty>
        )}

        {data && data.wallets > 0 && (
          <div className="panel flush">
            <div className="panel-head">
              <h2 className="grow">Apps <span className="count">{all.length}</span> <InfoTip label="What do these columns mean?"><b>Watched money</b><span>How much of your watchlist’s money sits in this app.</span><b>Largest dependence</b><span>The organisation with the biggest share of its own money here. Red means half or more.</span><b>Health</b><span>The app’s token price check from Alerts: Steady, Watch, Suspected exploit or Hacked. Not watched means no token is being checked.</span><b>Protocol risk</b><span>0 to 100 from who can change its code, past hacks, audits, recent upgrades and time live. Higher is riskier. Click Check protocol security to fill it in.</span></InfoTip></h2>
              <div style={{ width: 240 }}>
                <label htmlFor="filter" className="sr">Filter apps</label>
                <input id="filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter apps…" />
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="muted" style={{ padding: "28px 20px", margin: 0 }}>{filter ? "No app matches that filter." : data.scanned ? "No app positions found in the scanned wallets." : "Nothing scanned yet. Run a scan to fill the map."}</p>
            ) : (
              <div className="scroll">
                <table className="stack">
                  <thead><tr><th>App</th><th className="n">Watched money</th><th>Organisations</th><th>Largest dependence</th><th>Health</th><th>Protocol risk</th><th aria-hidden /></tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const h = data.health[r.dappId];
                      const s = data.security[r.dappId];
                      const hot = INCIDENT.includes(h?.level ?? "");
                      return (
                        <tr key={r.dappId} className={`click${hot ? " flag" : ""}`} onClick={(e) => !fromControl(e) && router.push(href(r.dappId))}>
                          <td><Link className="name" href={href(r.dappId)}>{r.dappName}</Link><span className="sub2">{r.chains.slice(0, 3).join(", ")}{r.chains.length > 3 ? ` +${r.chains.length - 3}` : ""}</span></td>
                          <td className="n" data-l="Watched money" style={{ minWidth: 120 }}>{usd(r.valueUsd)}<span className="meter" aria-hidden><i style={{ width: `${(r.valueUsd / max) * 100}%`, display: r.valueUsd / max < 0.02 ? "none" : undefined }} /></span></td>
                          <td data-l="Organisations">{r.orgs}<span className="sub2">{r.wallets} wallet{r.wallets === 1 ? "" : "s"}</span></td>
                          <td data-l="Largest dependence">{r.top ? <>{r.top.org}<span className="sub2" style={r.top.share >= 0.5 ? { color: "var(--crit)" } : undefined}>{pct(r.top.share)} of its money</span></> : <span className="muted">–</span>}</td>
                          <td data-l="Health">{h ? <HealthBadge level={h.level} title={h.note} /> : <span className="dotlabel">Not watched</span>}</td>
                          <td data-l="Protocol risk">{s ? <RiskBadge label={s.label} risk={s.risk} partial={s.partial} /> : <span className="dotlabel">Not checked</span>}</td>
                          <td className="go" aria-hidden>›</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {data && data.wallets > 0 && (
          <div className="row small">
            <button className="btn quiet small" onClick={() => runScan(true)} disabled={busy}>Rescan everything</button>
            <span className="muted">Scans are cached for a day.</span>
          </div>
        )}
        <Explain>
          <p><b>Largest dependence</b> is the organisation with the largest part of its own watched money in that app. Loans are left out, since debt isn&apos;t money at risk.</p>
          <p><b>Health</b> comes from the price checks and the hack list on <Link href="/alerts">Alerts</Link>.</p>
          <p><b>Protocol risk</b> (0–100) comes from who can upgrade the app&apos;s contracts, recent upgrades, audits and past hacks. An outlined badge is an estimate from track record alone, because no contracts were read. Checking it uses no Zerion requests.</p>
          {data?.quota && <p>{quotaLine(data.quota)}</p>}
        </Explain>
      </main>
    </>
  );
}
