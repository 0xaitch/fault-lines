"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Alert, Check, WatchedToken, WatchMode } from "@/lib/detect/types";
import type { TokenSuggestion } from "@/lib/detect/llama";
import { api, usd } from "../_ui/client";
import { InfoTip, Explain, HealthBadge, Icon, PageHead } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface Status {
  tokens: WatchedToken[]; checks: Check[]; alerts: Alert[];
  lastRun: { at: string; summary: { checked: number; opened: number; confirmed: number; zerionCalls: number; errors: string[] } } | null;
  recentHacks: { name: string; date: string; amountUsd: number | null; technique: string | null; chains: string[]; onMap: { dappId: string; dappName: string; valueUsd: number } | null }[];
  intervalMinutes: number; cost: { perRun: number; runsPerDay: number; perDay: number; onZerion: number; onLlama: number };
  quota: { dayLimit: number | null; dayRemaining: number | null; tier: string | null } | null;
  sample: boolean; apps: { dappId: string; dappName: string; valueUsd: number }[];
  pipeline: Record<string, { leads: number; contacted: number; replied: number; won: number }>;
}

const MODE_LABEL: Record<WatchMode, string> = { price: "Price vs ETH", "peg-usd": "Peg to $1", "peg-eth": "Peg to 1 ETH" };
const CHAINS = ["ethereum", "base", "arbitrum", "optimism", "polygon", "binance-smart-chain", "avalanche", "xdai", "linea", "scroll"];

function since(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

/** Token (solid) and ETH (dashed), each relative to its own first point, on a shared scale. */
function Spark({ token, eth, label, tone = "var(--ink)" }: { token: number[]; eth: number[]; label: string; tone?: string }) {
  if (token.length < 2) return <span className="muted small">no chart</span>;
  const rel = (s: number[]) => (s[0] ? s.map((v) => v / s[0]) : s);
  const a = rel(token);
  const b = eth.length > 1 ? rel(eth) : [];
  const all = [...a, ...b];
  const lo = Math.min(...all), hi = Math.max(...all);
  const W = 140, H = 36, pad = 3;
  const path = (s: number[]) => s.map((v, i) => `${i ? "L" : "M"}${((i / (s.length - 1)) * W).toFixed(1)},${(pad + (hi === lo ? 0.5 : (hi - v) / (hi - lo)) * (H - 2 * pad)).toFixed(1)}`).join("");
  const change = a.at(-1)! - 1;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${change >= 0 ? "up" : "down"} ${Math.abs(Math.round(change * 100))}% over 6 hours${b.length ? ", ETH dashed" : ""}`} style={{ display: "block", maxWidth: "100%" }}>
      {b.length > 0 && <path d={path(b)} fill="none" stroke="var(--faint)" strokeWidth="1.2" strokeDasharray="3 3" />}
      <path d={path(a)} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export default function AlertsPage() {
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [auto, setAuto] = useState(false);
  const [suggestions, setSuggestions] = useState<TokenSuggestion[] | null>(null);
  const [form, setForm] = useState({ dappId: "", chain: "ethereum", address: "", mode: "price" as WatchMode });

  const load = useCallback(async () => {
    try {
      setData(await api<Status>("/api/detect"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let live = true;
    api<Status>("/api/detect").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  const check = useCallback(async (force: boolean) => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ skipped: boolean; reason?: string; checked: number; opened: number; confirmed: number; zerionCalls: number; errors: string[] }>("/api/detect", { method: "POST", body: { force } });
      setNote(r.skipped ? r.reason ?? "Skipped" : `Checked ${r.checked} token${r.checked === 1 ? "" : "s"} (${r.zerionCalls} Zerion requests). ${r.opened} new alert${r.opened === 1 ? "" : "s"}, ${r.confirmed} confirmed.${r.errors.length ? ` Problems: ${r.errors.join("; ")}` : ""}`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }, [load]);

  // while the page is open, ask for a check every interval; the server skips it if one ran recently
  useEffect(() => {
    if (!auto || !data) return;
    const id = setInterval(() => void check(false), data.intervalMinutes * 60_000);
    return () => clearInterval(id);
  }, [auto, data, check]);

  async function setStatus(a: Alert, status: "dismissed" | "suspected") {
    try {
      await api(`/api/alerts/${a.id}`, { method: "PATCH", body: { status } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function addToken(t: { dappId: string; dappName: string; chain: string; address: string; mode: WatchMode; llamaId?: string | null; source?: "manual" | "DefiLlama" }) {
    setError("");
    try {
      await api("/api/tokens", { method: "POST", body: t });
      setSuggestions((s) => s?.filter((x) => x.dappId !== t.dappId) ?? null);
      setForm((f) => ({ ...f, address: "" }));
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function removeToken(id: string) {
    try {
      await api(`/api/tokens?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function suggest() {
    setError("");
    try {
      setSuggestions((await api<{ suggestions: TokenSuggestion[] }>("/api/tokens/suggest")).suggestions);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const checks = new Map((data?.checks ?? []).map((c) => [c.tokenId, c]));
  const open = (data?.alerts ?? []).filter((a) => a.status === "suspected" || a.status === "confirmed");
  const closed = (data?.alerts ?? []).filter((a) => !open.includes(a)).slice(0, 10);
  const app = data?.apps.find((a) => a.dappId === form.dappId);
  const hitsOnMap = (data?.recentHacks ?? []).filter((h) => h.onMap).length;

  const card = (a: Alert) => {
    const live = a.status === "suspected" || a.status === "confirmed";
    const p = data?.pipeline[a.id];
    return (
      <article key={a.id} className={live ? "callout crit" : "panel"} style={{ display: "block", padding: 0, overflow: "hidden" }}>
        <div className="row" style={{ alignItems: "flex-start", padding: "16px 20px", gap: 20 }}>
          <div className="grow" style={{ flexBasis: 320 }}>
            <div className="row" style={{ gap: 8, marginBottom: 8 }}><HealthBadge level={a.status} /><span className="small muted">{a.source} · {since(a.createdAt)}</span></div>
            <h2 style={{ fontSize: 18, marginBottom: 6 }}>{a.dappName}{a.symbol ? <span className="muted" style={{ fontWeight: 400 }}> · {a.symbol}</span> : null}</h2>
            <p style={{ marginBottom: 4 }}>{a.reason}</p>
            {a.confirmation ? (
              <p className="small muted">Confirmed by DefiLlama: <b>{a.confirmation.name}</b>, {new Date(a.confirmation.date).toLocaleDateString()}{a.confirmation.amountUsd ? `, ${usd(a.confirmation.amountUsd)} lost` : ""}{a.confirmation.technique ? ` (${a.confirmation.technique})` : ""}.</p>
            ) : a.status === "suspected" ? (
              <p className="small muted">Not on DefiLlama&apos;s hack list yet. Rechecked every run; marked unconfirmed after 3 days.</p>
            ) : null}
          </div>
          {a.spark.length > 1 && <div><Spark token={a.spark} eth={a.ethSpark} label={`${a.symbol} price`} tone={live ? "var(--crit)" : "var(--ink)"} /><p className="small muted" style={{ margin: "4px 0 0" }}>6h vs ETH (dashed)</p></div>}
        </div>
        <div className="row" style={{ padding: "10px 20px", borderTop: "1px solid var(--line)" }}>
          <Link className="btn small" href={`/drill/${encodeURIComponent(a.dappId)}?mode=incident`}>Who is exposed <Icon name="arrow" size={14} /></Link>
          {p && <Link className="small grow" href={`/pipeline?incident=${a.id}`}>{p.leads} lead{p.leads === 1 ? "" : "s"} · {p.contacted} contacted · {p.replied} replied</Link>}
          {!p && <span className="grow" />}
          {a.status === "dismissed" ? (
            <button className="btn small quiet" onClick={() => setStatus(a, "suspected")}>Reopen</button>
          ) : a.status !== "confirmed" ? (
            <button className="btn small quiet" onClick={() => setStatus(a, "dismissed")}>Dismiss as false alarm</button>
          ) : null}
        </div>
      </article>
    );
  };

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead eyebrow="Monitor" title="Alerts" sub="Exploits caught from price moves that ETH doesn't share, or receipt tokens slipping off their peg, then confirmed against DefiLlama's hack list.">
          <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-check every {data?.intervalMinutes ?? 60} min</label>
          <button className="btn" onClick={() => check(true)} disabled={busy || !data?.tokens.length}>{busy ? "Checking…" : "Check now"}</button>
        </PageHead>

        {data && (
          <div className="stats">
            <div className={open.length ? "crit" : undefined}><b>{open.length}</b><span>Open alerts</span></div>
            <div><b>{data.tokens.length}</b><span>Tokens watched</span></div>
            <div><b>{data.lastRun ? since(data.lastRun.at) : "Never"}</b><span>Last check</span></div>
            <div><b>{hitsOnMap}</b><span>Recent hacks touching the map</span></div>
          </div>
        )}
        {note && <p className="small muted" role="status">{note}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        {data && open.length === 0 && (
          <div className="callout ok">
            <span className="dotlabel ok" style={{ color: "var(--ink)", fontWeight: 550 }}>All clear</span>
            <p className="muted">{data.tokens.length ? `${data.tokens.length} watched token${data.tokens.length === 1 ? "" : "s"} look steady${data.lastRun ? ` as of ${since(data.lastRun.at)}` : ""}.` : "Watch a few tokens below to start detecting."}</p>
          </div>
        )}
        {open.map(card)}

        <div className="panel flush" style={{ marginTop: open.length ? 24 : 0 }}>
          <div className="panel-head"><h2 className="grow">Watched tokens <span className="count">{data?.tokens.length ?? 0}</span> <InfoTip label="How are tokens checked?"><b>Watching for</b><span>Price vs ETH flags a fall against ETH, so a market-wide drop doesn’t count. Peg to $1 or Peg to 1 ETH flags a stable or staked token slipping off its peg.</span><b>Watch</b><span>Down 12% in an hour and 10 points worse than ETH, or 1% off peg.</span><b>Suspected exploit</b><span>Down 25% in an hour and 20 points worse than ETH, or 3% off peg. Opens an alert.</span><b>Last 6 hours</b><span>The token’s recent price line, for a quick look.</span></InfoTip></h2></div>
          {data && data.tokens.length === 0 ? <p className="muted" style={{ padding: "20px", margin: 0 }}>None yet. Add the token of an app you hold money in, or get suggestions from DefiLlama.</p> : (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Token</th><th>App</th><th>Watching for</th><th>Status</th><th>Last 6 hours</th><th aria-hidden /></tr></thead>
                <tbody>
                  {(data?.tokens ?? []).map((t) => {
                    const c = checks.get(t.id);
                    return (
                      <tr key={t.id}>
                        <td><span className="name">{t.symbol}</span><span className="sub2">{t.chain}</span></td>
                        <td data-l="App">{t.dappName}</td>
                        <td data-l="Watching for" className="muted">{MODE_LABEL[t.mode]}</td>
                        <td data-l="Status">{c ? <><HealthBadge level={c.level} /><span className="sub2">{c.reason} · {since(c.at)}</span></> : <span className="dotlabel">Not checked yet</span>}</td>
                        <td data-l="Last 6 hours">{c ? <Spark token={c.spark} eth={t.mode === "peg-usd" ? [] : c.ethSpark} label={`${t.symbol} price`} /> : null}</td>
                        <td className="go">{!data?.sample && <button className="btn quiet small" onClick={() => removeToken(t.id)} aria-label={`Stop watching ${t.symbol}`} title="Stop watching">✕</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {data && !data.sample && (
          <details className="fold">
            <summary>Watch another token <span className="muted">· by address, or suggested from DefiLlama</span></summary>
            <div>
              <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); if (app) void addToken({ ...form, dappName: app.dappName }); }}>
                <div style={{ flex: "1 1 200px" }}>
                  <label htmlFor="t-app">App on your map</label>
                  <select id="t-app" value={form.dappId} onChange={(e) => setForm({ ...form, dappId: e.target.value })} required>
                    <option value="">Choose…</option>
                    {data.apps.map((a) => <option key={a.dappId} value={a.dappId}>{a.dappName} ({usd(a.valueUsd)})</option>)}
                  </select>
                </div>
                <div style={{ flex: "1 1 140px" }}>
                  <label htmlFor="t-chain">Chain</label>
                  <select id="t-chain" value={form.chain} onChange={(e) => setForm({ ...form, chain: e.target.value })}>{CHAINS.map((c) => <option key={c}>{c}</option>)}</select>
                </div>
                <div style={{ flex: "2 1 260px" }}>
                  <label htmlFor="t-addr">Token address</label>
                  <input id="t-addr" className="mono" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="0x…" pattern="0x[0-9a-fA-F]{40}" required />
                </div>
                <div style={{ flex: "1 1 150px" }}>
                  <label htmlFor="t-mode">Watch for</label>
                  <select id="t-mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as WatchMode })}>
                    {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <button className="btn">Watch</button>
              </form>
              <p className="small muted" style={{ marginTop: 8 }}>Price vs ETH for an app&apos;s own token. Peg for a receipt or wrapped token that should hold $1 or 1 ETH.</p>
              <button className="btn small ghost" onClick={suggest}>Suggest tokens from DefiLlama</button>
              {suggestions && (suggestions.length === 0 ? <p className="small muted" style={{ marginTop: 10 }}>No suggestions for the apps on your map that aren&apos;t already watched.</p> : (
                <ul className="flags" style={{ marginTop: 10 }}>
                  {suggestions.map((s) => (
                    <li key={s.dappId} className="row">
                      <span className="grow"><b>{s.dappName}</b> · {s.symbol ?? "token"} on {s.chain} <span className="mono muted">{s.address}</span></span>
                      <button className="btn small ghost" onClick={() => addToken({ dappId: s.dappId, dappName: s.dappName, chain: s.chain, address: s.address, mode: "price", llamaId: s.llamaId, source: "DefiLlama" })}>Watch price</button>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </details>
        )}

        <div className="panel flush">
          <div className="panel-head"><h2 className="grow">Recent hacks <span className="count">last 30 days · DefiLlama</span> <InfoTip label="Where do recent hacks come from?"><b>Source</b><span>DefiLlama’s public hack list. A hack can take a few hours to appear there.</span><b>On your map</b><span>How much watched money sits in the hacked app. Click it to see which organisations are exposed.</span></InfoTip></h2></div>
          {data && data.recentHacks.length === 0 ? <p className="muted" style={{ padding: "20px", margin: 0 }}>None listed, or DefiLlama didn&apos;t answer.</p> : (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Protocol</th><th>Date</th><th className="n">Lost</th><th>How</th><th>On your map</th></tr></thead>
                <tbody>
                  {(data?.recentHacks ?? []).map((h) => (
                    <tr key={h.name + h.date} className={h.onMap ? "flag" : undefined}>
                      <td><span className="name">{h.name}</span><span className="sub2">{h.chains.slice(0, 3).join(", ")}</span></td>
                      <td data-l="Date" className="muted" style={{ whiteSpace: "nowrap" }}>{new Date(h.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</td>
                      <td className="n" data-l="Lost">{h.amountUsd ? usd(h.amountUsd) : "–"}</td>
                      <td data-l="How" className="muted">{h.technique ?? "–"}</td>
                      <td data-l="On your map">{h.onMap ? <Link href={`/drill/${encodeURIComponent(h.onMap.dappId)}?mode=incident`} className="tag bad">{usd(h.onMap.valueUsd)} watched</Link> : <span className="muted">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {closed.length > 0 && (
          <details className="fold">
            <summary>Earlier alerts <span className="muted">· {closed.length}</span></summary>
            <div>{closed.map(card)}</div>
          </details>
        )}

        {data && (
          <Explain summary="How checks work, and what they cost">
            <p>Prices come from DefiLlama&apos;s free price feed in 5-minute steps, one request for every watched token, so a check every {data.intervalMinutes} minutes costs no Zerion requests.{data.cost.onZerion ? ` ${data.cost.onZerion} token${data.cost.onZerion === 1 ? " isn't" : "s aren't"} on DefiLlama and ${data.cost.onZerion === 1 ? "is" : "are"} checked on Zerion instead, at most hourly: about ${data.cost.perDay} Zerion requests a day.` : ""}{data.quota?.dayLimit && data.cost.perDay > data.quota.dayLimit * 0.6 ? ` Your plan allows ${data.quota.dayLimit} a day, so watch fewer of those tokens or raise ZERION_FALLBACK_MINUTES.` : ""}</p>
            <p>Once deployed, a scheduler runs the check (see the README). A hack in the last week on an app on your map opens an alert on the next check, even without a price signal.</p>
          </Explain>
        )}
      </main>
    </>
  );
}
