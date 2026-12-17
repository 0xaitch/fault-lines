"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AppPoint, Dashboard } from "@/lib/dashboard/build";
import { ago, api, pct, usd } from "./_ui/client";
import { Distribution, Explain, InfoTip, PageHead, Ring } from "./_ui/kit";
import { SampleBanner } from "./_ui/sample-banner";

type Dash = Dashboard & { sample: boolean };

const TONE: Record<string, string> = { high: "var(--crit)", medium: "var(--warn)", low: "var(--ok)", unknown: "var(--faint)" };
const VERDICT: Record<string, string> = { high: "High risk", medium: "Medium risk", low: "Low risk", unknown: "Not rated yet" };
const CHAIN: Record<string, string> = { "binance-smart-chain": "BNB Chain", xdai: "Gnosis", ethereum: "Ethereum", arbitrum: "Arbitrum", optimism: "Optimism", base: "Base", polygon: "Polygon", avalanche: "Avalanche" };
const chainName = (c: string) => CHAIN[c] ?? c.replace(/-/g, " ").replace(/^\w/, (m) => m.toUpperCase());
const CONTROL: Record<string, { label: string; color: string }> = {
  key: { label: "Single key", color: "var(--crit)" }, multisig: { label: "Multisig", color: "var(--warn)" },
  contract: { label: "Unidentified", color: "var(--faint)" }, unknown: { label: "Unreadable", color: "var(--faint)" },
  timelock: { label: "Timelock", color: "var(--info)" }, governance: { label: "Governance", color: "var(--info)" },
  fixed: { label: "Not upgradeable", color: "var(--ok)" },
};
const guarded = (c: Dashboard["control"]) => {
  const all = c.reduce((n, x) => n + x.contracts, 0);
  return all ? Math.round((c.filter((x) => ["fixed", "timelock", "governance"].includes(x.kind)).reduce((n, x) => n + x.contracts, 0) / all) * 100) : null;
};
const coverageTone = (v: number) => (v >= 75 ? "var(--ok)" : v >= 40 ? "var(--accent)" : "var(--warn)");

export default function DashboardPage() {
  const [d, setD] = useState<Dash | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<Dash>("/api/dashboard").then((x) => live && setD(x), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  return (
    <main className="dash">
      <SampleBanner show={!!d?.sample} />
      <PageHead eyebrow="Monitor" title="Dashboard" sub="Risk, coverage and where the watched money sits, at a glance. Built from cached data, so opening it costs no Zerion requests." />
      {error && <p className="callout crit">{error}</p>}
      {!d && !error && <div className="dash-grid">{[7, 5, 12, 7, 5].map((s, i) => <div key={i} className={`glass skel s${s}`} />)}</div>}
      {d && <Body d={d} />}
    </main>
  );
}

function Body({ d }: { d: Dash }) {
  const t = d.totals;
  const rated = d.apps.filter((a) => a.risk !== null && a.label !== "unknown");
  return (
    <>
      <div className="dash-grid">
        {/* hero: the risk of the watched money */}
        <section className="glass s7 hero">
          <div className="with-tip"><div className="card-eyebrow">Watched-money risk</div><InfoTip label="What is watched-money risk?"><b>Watched money</b><span>Funds in the treasury wallets on your watchlist: DAOs, protocols and funds.</span><b>What the score means</b><span>How risky the apps holding that money are, from 0 to 100. 55 and up is high, 30 to 54 medium, under 30 low.</span><b>How it’s worked out</b><span>Each app’s protocol risk, weighted by how much watched money sits in it. Apps not yet rated are left out and shown grey, never counted as safe.</span></InfoTip></div>
          <div className="hero-body">
            <Gauge value={d.risk.score} tone={TONE[d.risk.label]} />
            <div className="hero-copy">
              <div className={`verdict-title ${d.risk.label === "high" ? "bad" : d.risk.label === "medium" ? "mid" : d.risk.label === "low" ? "ok" : ""}`}>{VERDICT[d.risk.label]}</div>
              <p className="muted">
                {d.risk.score === null
                  ? "No app on the map has a risk score yet. Run the protocol security check from the exposure map."
                  : <>Average protocol risk across {usd(d.risk.ratedUsd)} in {d.risk.apps} rated apps, weighted by how much watched money each one holds.</>}
              </p>
              <Link href="/map" className="btn ghost small">Open the exposure map</Link>
            </div>
          </div>
          <Distribution
            label="Money inside apps, by protocol risk" total={usd(t.inAppsUsd)}
            parts={[
              { key: "high", label: "High", value: d.byRisk.high, shown: usd(d.byRisk.high), color: "var(--crit)" },
              { key: "medium", label: "Medium", value: d.byRisk.medium, shown: usd(d.byRisk.medium), color: "var(--warn)" },
              { key: "low", label: "Low", value: d.byRisk.low, shown: usd(d.byRisk.low), color: "var(--ok)" },
              { key: "none", label: "Not rated", value: d.byRisk.none, shown: usd(d.byRisk.none), color: "var(--faint)" },
            ]}
          />
        </section>

        {/* key figures */}
        <section className="s5 kpis">
          <Kpi label="Watched money" value={usd(t.watchedUsd)} sub={`${t.orgs} organisations · ${t.wallets} wallets`} />
          <Kpi label="Inside apps" value={usd(t.inAppsUsd)} sub={`${t.watchedUsd ? pct(t.inAppsUsd / t.watchedUsd) : "0%"} of watched money`} meter={t.watchedUsd ? t.inAppsUsd / t.watchedUsd : 0} />
          <Kpi label="Apps on the map" value={String(t.apps)} sub={`${rated.length} with a risk score`} meter={t.apps ? rated.length / t.apps : 0} />
          <Kpi
            label="Top 5 apps hold" value={pct(d.concentration.top5Share)}
            sub={d.concentration.topApp ? `${d.concentration.topApp.name} alone: ${pct(d.concentration.topApp.share)}` : "No money inside apps yet"}
            meter={d.concentration.top5Share} tone={d.concentration.top5Share >= 0.8 ? "var(--warn)" : undefined}
          />
        </section>

        {/* coverage rings */}
        <section className="glass s12">
          <div className="card-head"><div className="card-eyebrow">Coverage</div><span className="muted sm">How much of the picture is measured, not guessed</span></div>
          <div className="rings">
            {d.coverage.map((c) => (
              <div key={c.key} className="ring-cell" title={c.note}>
                <Ring value={c.value} caption="%" tone={coverageTone(c.value)} size={96} />
                <b>{c.label}</b>
                <span>{c.note}</span>
              </div>
            ))}
          </div>
        </section>

        {/* risk × money */}
        <section className="glass s7">
          <div className="card-head">
            <div className="card-eyebrow">Risk × exposure</div>
            <div className="legend">
              {(["high", "medium", "low"] as const).map((k) => <span key={k} style={{ "--c": TONE[k] } as React.CSSProperties}>{k[0].toUpperCase() + k.slice(1)}</span>)}
              <span className="hollow">Estimate</span>
            </div>
          </div>
          {rated.length ? <Scatter apps={rated} /> : <p className="muted">No rated apps yet.</p>}
          <p className="muted sm">Each dot is a rated app: further right is riskier, higher holds more watched money (log scale). Top-right is where an exploit would hurt most. {d.apps.length - rated.length} unrated apps are not plotted.</p>
        </section>

        {/* largest apps */}
        <section className="glass s5">
          <div className="card-head"><div className="card-eyebrow">Largest exposures</div><Link href="/map" className="sm">All {t.apps}</Link></div>
          <ol className="hbars">
            {d.apps.slice(0, 8).map((a) => (
              <li key={a.dappId}>
                <Link href={`/drill/${a.dappId}`} className="hb-name">{a.dappName}</Link>
                <span className="hb-val">{usd(a.valueUsd)}</span>
                <span className={`score-chip ${a.label}`} title={a.risk === null ? "Not rated" : `${VERDICT[a.label]}${a.partial ? " (estimate)" : ""}`}>{a.risk ?? "–"}{a.partial && a.risk !== null ? "*" : ""}</span>
                <span className="hb-track"><i style={{ width: `${(a.valueUsd / (d.apps[0]?.valueUsd || 1)) * 100}%`, background: TONE[a.label] }} /></span>
              </li>
            ))}
          </ol>
          <p className="muted sm">Bar colour is the app&apos;s protocol risk; * marks an estimate from track record alone.</p>
        </section>

        <BarCard className="s4" title="By chain" rows={d.chains.slice(0, 7).map((c) => ({ key: c.chain, label: chainName(c.chain), value: c.valueUsd }))} note={d.chains.length > 7 ? `${d.chains.length - 7} more chains` : undefined} />
        <BarCard className="s4" title="By position type" rows={d.types.map((x) => ({ key: x.type, label: x.type[0].toUpperCase() + x.type.slice(1), value: x.valueUsd }))} />

        {/* upgrade control */}
        <section className="glass s4">
          <div className="card-head"><div className="with-tip"><div className="card-eyebrow">Who can upgrade</div><InfoTip label="What does who can upgrade mean?" align="end"><b>What it shows</b><span>Who can change an app’s smart contracts after money is deposited.</span><b>Why it matters</b><span>A single key or a small multisig can swap the code at once. A timelock or a governance vote gives depositors time to leave.</span><b>Guarded</b><span>Contracts that can’t be upgraded, or only through a timelock or a vote.</span></InfoTip></div></div>
          {d.control.length ? (
            <>
              <div className="split" style={{ marginBottom: 16 }}>
                <Ring value={guarded(d.control)} caption="% guarded" tone="var(--info)" size={96} />
                <p className="muted sm grow" style={{ margin: 0 }}>Share of contracts read that can&apos;t be upgraded, or only through a timelock or a governance vote. The rest can be changed at once by a key or a multisig.</p>
              </div>
              <Distribution
                label="Contracts read, by who controls upgrades" total={`${d.control.reduce((n, c) => n + c.contracts, 0)} contracts`}
                parts={d.control.map((c) => ({ key: c.kind, label: CONTROL[c.kind]?.label ?? c.kind, value: c.contracts, shown: String(c.contracts), color: CONTROL[c.kind]?.color ?? "var(--faint)" }))}
              />
              <ul className="kvl">
                {d.control.filter((c) => c.valueUsd > 0).slice(0, 4).map((c) => <li key={c.kind}><span>{CONTROL[c.kind]?.label ?? c.kind}</span><b>{usd(c.valueUsd)}</b></li>)}
              </ul>
            </>
          ) : <p className="muted">No contracts read yet.</p>}
        </section>

        {/* detection */}
        <section className="glass s4">
          <div className="card-head"><div className="with-tip"><div className="card-eyebrow">Exploit detection</div><InfoTip label="How does exploit detection work?"><b>What it watches</b><span>The token of each app on your map, priced every few minutes against ETH, so a market-wide fall doesn’t count.</span><b>Watch</b><span>Down 12% or more in an hour and at least 10 points worse than ETH, or a stable token 1% off its peg.</span><b>Suspected</b><span>Down 25% or more in an hour and 20 points worse than ETH, or 3% off its peg. This opens an alert.</span><b>Known hacks</b><span>A hack on DefiLlama’s list for an app on your map opens an alert too, even with no price move.</span></InfoTip></div><Link href="/alerts" className="sm">Alerts</Link></div>
          <div className="split">
            <Ring value={d.detection.tokens ? Math.round((d.detection.ok / Math.max(1, d.detection.ok + d.detection.watch + d.detection.suspected)) * 100) : null} caption="% calm" tone="var(--ok)" size={96} />
            <ul className="kvl grow">
              <li><span className="dotlabel ok">Calm</span><b>{d.detection.ok}</b></li>
              <li><span className="dotlabel mid">Watch</span><b>{d.detection.watch}</b></li>
              <li><span className="dotlabel bad">Suspected</span><b>{d.detection.suspected}</b></li>
              <li><span>Open incidents (7 days)</span><b className={d.detection.openAlerts ? "crit-ink" : ""}>{d.detection.openAlerts}</b></li>
            </ul>
          </div>
          <p className="muted sm">{d.detection.tokens} tokens price-checked against ETH for sudden drops.</p>
        </section>

        {/* pipeline */}
        <section className="glass s5">
          <div className="card-head"><div className="card-eyebrow">Pipeline</div><Link href="/pipeline" className="sm">Open</Link></div>
          {d.pipeline ? <Funnel p={d.pipeline} /> : <p className="muted">Locked. Save the access token on the Pipeline page to see lead counts here.</p>}
        </section>

        {/* quota */}
        <section className="glass s3">
          <div className="card-head"><div className="with-tip"><div className="card-eyebrow">Zerion today</div><InfoTip label="What is the Zerion allowance?" align="end"><b>What it shows</b><span>How much of today’s Zerion API allowance this app has used. Zerion supplies the wallet and position data.</span><b>Requests</b><span>Every call to Zerion counts here.</span><b>App positions</b><span>The heavier call that lists a wallet’s DeFi positions. Zerion caps it separately.</span><b>When it runs out</b><span>Scans pause until 00:00 UTC. Pages keep working from saved data.</span></InfoTip></div></div>
          {d.quota ? (
            <>
              <QuotaMeter label="Requests" q={d.quota.standard} />
              <QuotaMeter label="App positions" q={d.quota.advanced} />
              <p className="muted sm">Last read {ago(d.quota.seenAt)}. Resets at 00:00 UTC.</p>
            </>
          ) : <p className="muted">No Zerion request seen in the last day.</p>}
        </section>
      </div>

      <Explain summary="How these numbers are made">
        <p><b>Watched-money risk</b> is the average protocol risk score (0–100) of the apps holding watched money, weighted by how much each holds. Only rated apps count; unrated money is shown grey, never treated as safe. 55 and above is high, 30–54 medium.</p>
        <p><b>Coverage</b> rings show how complete the picture is: wallets with a scan, money in rated apps, money in apps whose contracts were actually read, money in apps with a price-checked token, and scans under a day old.</p>
        <p>Everything here comes from cached scans and checks, so opening the dashboard spends no Zerion requests.</p>
      </Explain>
    </>
  );
}

function Kpi({ label, value, sub, meter, tone }: { label: string; value: string; sub: string; meter?: number; tone?: string }) {
  return (
    <div className="glass kpi">
      <span className="card-eyebrow">{label}</span>
      <b>{value}</b>
      <span className="muted sm">{sub}</span>
      {meter !== undefined && <span className="kpi-meter" aria-hidden><i style={{ width: `${Math.max(0, Math.min(1, meter)) * 100}%`, background: tone }} /></span>}
    </div>
  );
}

/** A half-circle gauge with the low / medium / high bands under the value arc. */
function Gauge({ value, tone }: { value: number | null; tone: string }) {
  const W = 220, R = 92, cx = W / 2, cy = 104;
  const pt = (v: number) => {
    const a = Math.PI * (1 - v / 100);
    return [cx + R * Math.cos(a), cy - R * Math.sin(a)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from), [x2, y2] = pt(to);
    return `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`;
  };
  const v = value === null ? null : Math.max(0, Math.min(100, value));
  const [mx, my] = v === null ? [0, 0] : pt(v);
  return (
    <div className="gauge" role="img" aria-label={`Risk ${value ?? "unknown"} out of 100`}>
      <svg viewBox={`0 0 ${W} 120`} width={W} height={120} aria-hidden>
        {[[0, 29.5, "var(--ok)"], [30.5, 54.5, "var(--warn)"], [55.5, 100, "var(--crit)"]].map(([a, b, c]) => (
          <path key={String(a)} d={arc(a as number, b as number)} stroke={c as string} strokeOpacity=".22" strokeWidth="12" fill="none" />
        ))}
        {v !== null && v > 0 && <path className="gauge-arc" d={arc(0, v)} stroke={tone} strokeWidth="12" strokeLinecap="round" fill="none" pathLength={100} style={{ strokeDasharray: "100 100" }} />}
        {v !== null && <circle cx={mx} cy={my} r="8" fill="var(--panel)" stroke={tone} strokeWidth="3" />}
        <text x={cx - R} y={cy + 14} textAnchor="middle" className="gauge-tick">0</text>
        <text x={cx + R} y={cy + 14} textAnchor="middle" className="gauge-tick">100</text>
      </svg>
      <div className="gauge-val"><b>{value ?? "–"}</b><small>of 100</small></div>
    </div>
  );
}

type LabelPos = { x: number; y: number; textAnchor: "start" | "middle" | "end" };

/**
 * Names every dot it can: largest money first, each label tries right, left, above, then below its dot
 * and takes the first spot that stays inside the plot and clear of other labels and dots. A dot with
 * no free spot stays unlabelled (its name is on hover and in the table view).
 */
function placeLabels(pts: { id: string; name: string; cx: number; cy: number; value: number }[], box: { l: number; r: number; t: number; b: number }) {
  const CH = 7.2, HGT = 14, GAP = 11;
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = pts.map((p) => ({ x0: p.cx - 7, x1: p.cx + 7, y0: p.cy - 7, y1: p.cy + 7 }));
  const out = new Map<string, LabelPos>();
  for (const p of pts.slice().sort((a, b) => b.value - a.value)) {
    const w = p.name.length * CH;
    const tries: [LabelPos, { x0: number; x1: number; y0: number; y1: number }][] = [
      [{ x: p.cx + GAP, y: p.cy + 4, textAnchor: "start" }, { x0: p.cx + GAP, x1: p.cx + GAP + w, y0: p.cy - HGT / 2, y1: p.cy + HGT / 2 }],
      [{ x: p.cx - GAP, y: p.cy + 4, textAnchor: "end" }, { x0: p.cx - GAP - w, x1: p.cx - GAP, y0: p.cy - HGT / 2, y1: p.cy + HGT / 2 }],
      [{ x: p.cx, y: p.cy - GAP - 2, textAnchor: "middle" }, { x0: p.cx - w / 2, x1: p.cx + w / 2, y0: p.cy - GAP - HGT, y1: p.cy - GAP }],
      [{ x: p.cx, y: p.cy + GAP + 10, textAnchor: "middle" }, { x0: p.cx - w / 2, x1: p.cx + w / 2, y0: p.cy + GAP, y1: p.cy + GAP + HGT }],
    ];
    for (const [pos, r] of tries) {
      const inside = r.x0 >= box.l + 2 && r.x1 <= box.r - 2 && r.y0 >= box.t && r.y1 <= box.b;
      const clear = taken.every((o) => r.x1 < o.x0 || r.x0 > o.x1 || r.y1 < o.y0 || r.y0 > o.y1);
      if (inside && clear) { out.set(p.id, pos); taken.push(r); break; }
    }
  }
  return out;
}

/** Rated apps: protocol risk across, watched money up (log scale). Hover or focus a dot for its numbers. */
function Scatter({ apps }: { apps: AppPoint[] }) {
  const [hover, setHover] = useState<AppPoint | null>(null);
  const W = 640, H = 300, L = 54, B = 32, T = 14, Rr = 14;
  const vals = apps.map((a) => Math.max(1, a.valueUsd));
  const lo = Math.floor(Math.log10(Math.min(...vals))), hi = Math.ceil(Math.log10(Math.max(...vals)));
  const span = Math.max(1, hi - lo);
  const x = (r: number) => L + (r / 100) * (W - L - Rr);
  const y = (v: number) => T + (1 - (Math.log10(Math.max(1, v)) - lo) / span) * (H - T - B);
  const labels = placeLabels(apps.map((a) => ({ id: a.dappId, name: a.dappName, cx: x(a.risk ?? 0), cy: y(a.valueUsd), value: a.valueUsd })), { l: L, r: W - Rr, t: T, b: H - B });
  return (
    <div className="scatter">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rated apps by protocol risk and watched money">
        <rect x={x(55)} y={T} width={x(100) - x(55)} height={H - T - B} fill="var(--crit)" opacity=".05" />
        {Array.from({ length: span + 1 }, (_, i) => lo + i).map((p) => (
          <g key={p}>
            <line x1={L} x2={W - Rr} y1={y(10 ** p)} y2={y(10 ** p)} stroke="var(--line)" />
            <text x={L - 8} y={y(10 ** p) + 4} textAnchor="end" className="axis">{usd(10 ** p)}</text>
          </g>
        ))}
        {[0, 30, 55, 100].map((r) => (
          <g key={r}>
            <line x1={x(r)} x2={x(r)} y1={T} y2={H - B} stroke="var(--line)" strokeDasharray={r === 30 || r === 55 ? "3 4" : undefined} />
            <text x={x(r)} y={H - B + 18} textAnchor="middle" className="axis">{r}</text>
          </g>
        ))}
        <text x={x(77.5)} y={T + 16} textAnchor="middle" className="axis zone">HIGH RISK</text>
        {apps.map((a) => {
          const cx = x(a.risk ?? 0), cy = y(a.valueUsd), c = TONE[a.label];
          return (
            <g key={a.dappId} tabIndex={0} onMouseEnter={() => setHover(a)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(a)} onBlur={() => setHover(null)} className="dot">
              <circle cx={cx} cy={cy} r="14" fill="transparent" />
              <circle cx={cx} cy={cy} r={hover?.dappId === a.dappId ? 8 : 6} fill={a.partial ? "var(--panel)" : c} stroke={a.partial ? c : "var(--panel)"} strokeWidth="2" />
              {labels.has(a.dappId) && <text {...labels.get(a.dappId)} className="dot-label">{a.dappName}</text>}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="tip" style={{ left: `${(x(hover.risk ?? 0) / W) * 100}%`, top: `${(y(hover.valueUsd) / H) * 100}%` }}>
          <b>{hover.dappName}</b>
          <span>Risk {hover.risk} · {VERDICT[hover.label]}{hover.partial ? " (estimate)" : ""}</span>
          <span>{usd(hover.valueUsd)} watched money</span>
        </div>
      )}
      <details className="table-view">
        <summary>Show as a table</summary>
        <table><thead><tr><th>App</th><th>Risk</th><th>Watched money</th></tr></thead>
          <tbody>{apps.map((a) => <tr key={a.dappId}><td>{a.dappName}</td><td>{a.risk}{a.partial ? " (estimate)" : ""}</td><td>{usd(a.valueUsd)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function BarCard({ className, title, rows, note }: { className: string; title: string; rows: { key: string; label: string; value: number }[]; note?: string }) {
  const max = rows[0]?.value || 1;
  const total = rows.reduce((n, r) => n + r.value, 0);
  return (
    <section className={`glass ${className}`}>
      <div className="card-head"><div className="card-eyebrow">{title}</div></div>
      {rows.length ? (
        <ol className="hbars compact">
          {rows.map((r) => (
            <li key={r.key} title={`${r.label}: ${usd(r.value)}`}>
              <span className="hb-name">{r.label}</span>
              <span className="hb-val">{usd(r.value)}</span>
              <span className="hb-share">{total ? pct(r.value / total) : ""}</span>
              <span className="hb-track"><i style={{ width: `${(r.value / max) * 100}%` }} /></span>
            </li>
          ))}
        </ol>
      ) : <p className="muted">Nothing scanned yet.</p>}
      {note && <p className="muted sm">{note}</p>}
    </section>
  );
}

function Funnel({ p }: { p: NonNullable<Dashboard["pipeline"]> }) {
  const max = Math.max(1, ...p.stages.map((s) => s.count));
  return (
    <>
      <ol className="funnel">
        {p.stages.map((s) => (
          <li key={s.stage} className={s.stage} title={`${s.count} leads · ${usd(s.valueUsd)} exposed`}>
            <span>{s.stage[0].toUpperCase() + s.stage.slice(1)}</span>
            <span className="hb-track"><i style={{ width: `${(s.count / max) * 100}%` }} /></span>
            <b>{s.count}</b>
          </li>
        ))}
      </ol>
      <p className="muted sm">{p.open} open · {p.won} won</p>
    </>
  );
}

function QuotaMeter({ label, q }: { label: string; q: { left: number; limit: number } | null }) {
  const f = q && q.limit ? q.left / q.limit : 0;
  return (
    <div className="quota">
      <div><span>{label}</span><b>{q ? `${q.left} / ${q.limit}` : "–"}</b></div>
      <span className="kpi-meter"><i style={{ width: `${f * 100}%`, background: f < 0.2 ? "var(--warn)" : undefined }} /></span>
    </div>
  );
}
