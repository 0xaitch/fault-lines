"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Alert, Check, WatchedToken, WatchMode } from "@/lib/detect/types";
import type { TokenSuggestion } from "@/lib/detect/llama";
import { api, usd } from "../_ui/client";
import { SampleBanner } from "../_ui/sample-banner";

interface Status {
  tokens: WatchedToken[]; checks: Check[]; alerts: Alert[];
  lastRun: { at: string; summary: { checked: number; opened: number; confirmed: number; zerionCalls: number; errors: string[] } } | null;
  recentHacks: { name: string; date: string; amountUsd: number | null; technique: string | null; chains: string[]; onMap: { dappId: string; dappName: string; valueUsd: number } | null }[];
  intervalMinutes: number; cost: { perRun: number; runsPerDay: number; perDay: number };
  quota: { dayLimit: number | null; dayRemaining: number | null; tier: string | null } | null;
  sample: boolean; apps: { dappId: string; dappName: string; valueUsd: number }[];
  pipeline: Record<string, { leads: number; contacted: number; replied: number; won: number }>;
}

const MODE_LABEL: Record<WatchMode, string> = { price: "Price vs ETH", "peg-usd": "Peg to $1", "peg-eth": "Peg to 1 ETH" };
const LEVEL: Record<string, { label: string; cls: string }> = {
  ok: { label: "steady", cls: "tag ok" }, watch: { label: "watch", cls: "tag mid" }, suspected: { label: "suspected exploit", cls: "tag bad" },
  confirmed: { label: "confirmed hack", cls: "tag bad" }, unconfirmed: { label: "not confirmed", cls: "tag" }, dismissed: { label: "dismissed", cls: "tag" },
};
const CHAINS = ["ethereum", "base", "arbitrum", "optimism", "polygon", "binance-smart-chain", "avalanche", "xdai", "linea", "scroll"];

function since(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

/** Token (claret) and ETH (grey, dashed), each relative to its own first point, on a shared scale. */
function Spark({ token, eth, label }: { token: number[]; eth: number[]; label: string }) {
  if (token.length < 2) return <span className="muted small">no chart</span>;
  const rel = (s: number[]) => (s[0] ? s.map((v) => v / s[0]) : s);
  const a = rel(token);
  const b = eth.length > 1 ? rel(eth) : [];
  const all = [...a, ...b];
  const lo = Math.min(...all), hi = Math.max(...all);
  const W = 160, H = 40, pad = 3;
  const path = (s: number[]) => s.map((v, i) => `${i ? "L" : "M"}${((i / (s.length - 1)) * W).toFixed(1)},${(pad + (hi === lo ? 0.5 : (hi - v) / (hi - lo)) * (H - 2 * pad)).toFixed(1)}`).join("");
  const change = a.at(-1)! - 1;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${change >= 0 ? "up" : "down"} ${Math.abs(Math.round(change * 100))}% over 6 hours${b.length ? ", ETH dashed" : ""}`} style={{ display: "block", maxWidth: "100%" }}>
      {b.length > 0 && <path d={path(b)} fill="none" stroke="var(--mute)" strokeWidth="1.2" strokeDasharray="3 3" />}
      <path d={path(a)} fill="none" stroke="var(--claret)" strokeWidth="2" />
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

  const card = (a: Alert) => (
    <div key={a.id} className="panel" style={a.status === "suspected" || a.status === "confirmed" ? { borderColor: "var(--claret)" } : undefined}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="grow">
          <p style={{ marginBottom: 4 }}><span className={LEVEL[a.status].cls}>{LEVEL[a.status].label}</span> <span className="small muted">· {a.source} · {since(a.createdAt)}</span></p>
          <h2 style={{ marginBottom: 6 }}>{a.dappName}{a.symbol ? <span className="muted"> · {a.symbol}</span> : null}</h2>
          <p>{a.reason}</p>
          {a.confirmation ? (
            <p className="small">Confirmed by DefiLlama&apos;s hack list: <b>{a.confirmation.name}</b>, {new Date(a.confirmation.date).toLocaleDateString()}{a.confirmation.amountUsd ? `, ${usd(a.confirmation.amountUsd)} lost` : ""}{a.confirmation.technique ? ` (${a.confirmation.technique})` : ""}.</p>
          ) : a.status === "suspected" ? (
            <p className="small muted">Not on DefiLlama&apos;s hack list yet. Checked on every run; marked unconfirmed after 3 days.</p>
          ) : null}
        </div>
        {a.spark.length > 1 && <div><Spark token={a.spark} eth={a.ethSpark} label={`${a.symbol} price`} /><p className="small muted" style={{ marginTop: 2 }}>6h · {a.symbol} vs ETH (dashed)</p></div>}
      </div>
      <div className="row">
        <Link className="btn small" href={`/drill/${encodeURIComponent(a.dappId)}?mode=incident`}>Who is exposed</Link>
        {data?.pipeline[a.id] && <Link className="small" href={`/pipeline?incident=${a.id}`}>Pipeline: {data.pipeline[a.id].leads} lead{data.pipeline[a.id].leads === 1 ? "" : "s"}, {data.pipeline[a.id].contacted} contacted, {data.pipeline[a.id].replied} replied</Link>}
        {a.status === "dismissed" ? (
          <button className="btn small ghost" onClick={() => setStatus(a, "suspected")}>Reopen</button>
        ) : a.status !== "confirmed" ? (
          <button className="btn small ghost" onClick={() => setStatus(a, "dismissed")}>Dismiss as false alarm</button>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <h1>Alerts</h1>
        <p className="lede">Each app on the map can have tokens watched: its own token, or the receipt token depositors hold. A sudden drop that ETH doesn&apos;t share, or a receipt token slipping off its peg, raises a suspected exploit. DefiLlama&apos;s hack list confirms it, and also raises alerts for apps on your map that were hacked without a price signal.</p>

        {data && (
          <div className="stats">
            <div><b>{open.length}</b><span>open alerts</span></div>
            <div><b>{data.tokens.length}</b><span>tokens watched</span></div>
            <div><b>{data.lastRun ? since(data.lastRun.at) : "never"}</b><span>last check</span></div>
            <div><b>{data.cost.perDay}</b><span>Zerion requests a day at one check every {data.intervalMinutes} min</span></div>
          </div>
        )}
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="btn" onClick={() => check(true)} disabled={busy || !data?.tokens.length}>{busy ? "Checking…" : "Check now"}</button>
          <label className="row small" style={{ fontWeight: 400, margin: 0, gap: 6 }}>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} style={{ width: 18, height: 18 }} />
            Keep checking every {data?.intervalMinutes ?? 60} min while this page is open
          </label>
        </div>
        {data && (
          <p className="small muted">
            One check costs {data.cost.perRun} Zerion requests (each watched token plus ETH), from the standard allowance, not the app-positions one.
            {data.quota?.dayLimit ? ` Your plan allows ${data.quota.dayLimit} a day${data.cost.perDay > data.quota.dayLimit * 0.6 ? ", so watch fewer tokens or raise DETECT_INTERVAL_MINUTES" : ""}.` : ""} Once deployed, a scheduler runs the check (see the README).
          </p>
        )}
        {note && <p className="small" role="status">{note}</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <h2 style={{ marginTop: 24 }}>Open alerts</h2>
        {data && open.length === 0 && <div className="panel empty"><p className="muted" style={{ margin: "0 auto" }}>Nothing open. {data.tokens.length ? "Watched tokens look steady." : "Watch a few tokens below to start."}</p></div>}
        {open.map(card)}

        <div className="panel" style={{ marginTop: 24 }}>
          <h2>Watched tokens</h2>
          {data && data.tokens.length === 0 ? <p className="muted">None yet. Add the token of an app you hold money in, or get suggestions from DefiLlama.</p> : (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Token</th><th>App</th><th>Watching for</th><th>Last check</th><th>6 hours</th><th /></tr></thead>
                <tbody>
                  {(data?.tokens ?? []).map((t) => {
                    const c = checks.get(t.id);
                    return (
                      <tr key={t.id}>
                        <td><b>{t.symbol}</b><div className="small muted mono">{t.chain}</div></td>
                        <td data-l="App">{t.dappName}</td>
                        <td data-l="Watching for" className="small">{MODE_LABEL[t.mode]}</td>
                        <td data-l="Last check">{c ? <><span className={LEVEL[c.level].cls}>{LEVEL[c.level].label}</span><div className="small muted">{c.reason} · {since(c.at)}</div></> : <span className="muted small">not checked yet</span>}</td>
                        <td data-l="6 hours">{c ? <Spark token={c.spark} eth={t.mode === "peg-usd" ? [] : c.ethSpark} label={`${t.symbol} price`} /> : null}</td>
                        <td>{!data?.sample && <button className="btn small ghost" onClick={() => removeToken(t.id)} aria-label={`Stop watching ${t.symbol}`}>Remove</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data && !data.sample && (
            <>
              <h3 style={{ marginTop: 18 }}>Watch a token</h3>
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
              <p className="small muted" style={{ marginTop: 8 }}>Price vs ETH for an app&apos;s own token. Peg for a receipt or wrapped token that should stay at $1 or 1 ETH.</p>
              <p><button className="btn small ghost" onClick={suggest}>Suggest tokens from DefiLlama</button></p>
              {suggestions && (suggestions.length === 0 ? <p className="small muted">No suggestions for the apps on your map that aren&apos;t already watched.</p> : (
                <ul className="flags">
                  {suggestions.map((s) => (
                    <li key={s.dappId} className="row">
                      <span className="grow"><b>{s.dappName}</b>: {s.symbol ?? "token"} on {s.chain} <span className="mono muted">{s.address}</span></span>
                      <button className="btn small" onClick={() => addToken({ dappId: s.dappId, dappName: s.dappName, chain: s.chain, address: s.address, mode: "price", llamaId: s.llamaId, source: "DefiLlama" })}>Watch price</button>
                    </li>
                  ))}
                </ul>
              ))}
            </>
          )}
        </div>

        <div className="panel">
          <h2>Recent hacks on DefiLlama</h2>
          <p className="small muted">The last 30 days. Apps on your map are flagged, and a hack in the last week opens an alert on the next check.</p>
          {data && data.recentHacks.length === 0 ? <p className="muted">None listed, or DefiLlama didn&apos;t answer.</p> : (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Protocol</th><th>Date</th><th>Lost</th><th>How</th><th>On your map</th></tr></thead>
                <tbody>
                  {(data?.recentHacks ?? []).map((h) => (
                    <tr key={h.name + h.date}>
                      <td><b>{h.name}</b><div className="small muted">{h.chains.join(", ")}</div></td>
                      <td className="n" data-l="Date">{new Date(h.date).toLocaleDateString()}</td>
                      <td className="n" data-l="Lost">{h.amountUsd ? usd(h.amountUsd) : "–"}</td>
                      <td className="small" data-l="How">{h.technique ?? "–"}</td>
                      <td data-l="On your map">{h.onMap ? <Link href={`/drill/${encodeURIComponent(h.onMap.dappId)}?mode=incident`} className="warn">{usd(h.onMap.valueUsd)} watched</Link> : <span className="muted small">no</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {closed.length > 0 && (
          <>
            <h2>Earlier alerts</h2>
            {closed.map(card)}
          </>
        )}
      </main>
    </>
  );
}
