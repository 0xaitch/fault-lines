/**
 * The contagion report, rendered from a frozen snapshot. No hooks and no client-only imports, so the
 * public page renders it on the server and the publisher previews it in the browser.
 * Charts are single-series horizontal bars (one hue, values printed at the bar end), so each is
 * also readable as a list; the numbers are in the text, never in color alone.
 */
import type { Report } from "@/lib/showcase/report";

const usd = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const RISK: Record<string, string> = { high: "tag bad", medium: "tag mid", low: "tag ok", unknown: "tag" };
const CONTROL: [string, string][] = [["key", "A single key"], ["multisig", "A multisig, no timelock"], ["contract", "A contract we couldn't identify"], ["unknown", "Upgradeable, upgrader unreadable"], ["timelock", "A timelock"], ["governance", "A governance vote"], ["fixed", "Nobody: not upgradeable"]];

function Bars({ items, label }: { items: { name: string; value: number; shown: string; note?: React.ReactNode }[]; label: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ol className="bars" aria-label={label}>
      {items.map((i) => (
        <li key={i.name}>
          <span className="bar-name">{i.name}{i.note ? <span className="bar-note">{i.note}</span> : null}</span>
          <span className="bar-track" title={`${i.name}: ${i.shown}`}><i style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} /></span>
          <b className="bar-value">{i.shown}</b>
        </li>
      ))}
    </ol>
  );
}

export function ReportView({ r, url }: { r: Report; url?: string | null }) {
  const controlTotal = Object.values(r.control).reduce((n, v) => n + (v ?? 0), 0);
  return (
    <article className="report">
      <header>
        <p className={r.sample ? "kicker sample" : "kicker"}>Fault Lines · contagion report{r.sample ? " · sample data, not real" : ""}</p>
        <h1>{r.title}</h1>
        <p className="lede">
          Where {r.totals.orgs} DAO and protocol treasuries keep their money inside DeFi apps, which apps many of them depend on at once, and how safely those apps are run.
          {r.dataTo ? ` Wallet data from ${date(r.dataFrom ?? r.dataTo)} to ${date(r.dataTo)}.` : ""}{r.anonymised ? " Treasuries are numbered, not named." : ""}
        </p>
      </header>

      <div className="stats">
        <div><b>{usd(r.totals.watchedUsd)}</b><span>in {r.totals.orgs} treasuries</span></div>
        <div><b>{usd(r.totals.inAppsUsd)}</b><span>inside {r.totals.apps} DeFi apps</span></div>
        <div><b>{r.concentration.over20} of {r.concentration.orgsInApps}</b><span>keep 20%+ in a single app</span></div>
        <div><b>{r.hacks.total}</b><span>hacks in the last 30 days{r.hacks.lostUsd ? `, ${usd(r.hacks.lostUsd)} lost` : ""}</span></div>
      </div>

      <section>
        <h2>Where the money sits</h2>
        <p>Watched treasury money by app, largest first. Loans are left out: debt isn&apos;t money at risk.</p>
        <Bars label="Watched money by app" items={r.apps.slice(0, 10).map((a) => ({
          name: a.dappName, value: a.valueUsd, shown: usd(a.valueUsd),
          note: <><span>{a.orgs} treasur{a.orgs === 1 ? "y" : "ies"}</span>{a.risk && a.risk.risk !== null ? <span className={`${RISK[a.risk.label]}${a.risk.partial ? " est" : ""}`}>{a.risk.label} risk{a.risk.partial ? "*" : ""}</span> : null}{a.incident ? <span className="tag bad">{a.incident === "confirmed" ? "hacked" : "suspected exploit"}</span> : null}</>,
        }))} />
        {r.apps.some((a) => a.risk?.partial) && <p className="small muted">* Outlined: risk from track record only (audits, past hacks, age); the app&apos;s contracts weren&apos;t read.</p>}
      </section>

      {r.hotspots.length > 0 && (
        <section>
          <h2>The fault lines</h2>
          <p>Apps that three or more treasuries depend on at the same time. A failure in one of these doesn&apos;t hit one treasury: it hits all of them at once.</p>
          <Bars label="Apps shared by three or more treasuries" items={r.hotspots.map((h) => ({ name: h.dappName, value: h.orgs, shown: `${h.orgs} treasuries`, note: <><span>{usd(h.valueUsd)}</span>{h.risk ? <span className={RISK[h.risk]}>{h.risk} risk</span> : null}</> }))} />
        </section>
      )}

      <section>
        <h2>Concentration</h2>
        <p>
          Of {r.concentration.orgsInApps} treasuries with money in apps, <b>{r.concentration.over20}</b> keep at least a fifth of their watched money in a single app
          {r.concentration.over50 ? <>, and <b>{r.concentration.over50}</b> keep more than half</> : null}.
          {r.concentration.largest ? <> The largest single dependence (of treasuries with $100K+ in one app): {r.concentration.largest.org}, with {pct(r.concentration.largest.share)} of its watched money ({usd(r.concentration.largest.exposedUsd)}) in {r.concentration.largest.dappName}.</> : null}
        </p>
      </section>

      {controlTotal > 0 && (
        <section>
          <h2>Who can change the code</h2>
          <p>For {controlTotal} contracts holding this money (or approved to move it), who can swap their code. Read from the chain: proxy admins followed to the key, multisig, timelock or vote behind them.</p>
          <Bars label="Contracts by who can upgrade them" items={CONTROL.filter(([k]) => r.control[k as keyof Report["control"]]).map(([k, label]) => ({ name: label, value: r.control[k as keyof Report["control"]] ?? 0, shown: String(r.control[k as keyof Report["control"]]) }))} />
        </section>
      )}

      <section>
        <h2>This month&apos;s incidents</h2>
        {r.incidents.length === 0 && r.hacks.touchingWatched.length === 0 ? (
          <p>None of the {r.hacks.total} hacks listed by DefiLlama in the last 30 days hit an app these treasuries use, and no exploit alerts were raised.</p>
        ) : (
          <ul className="flags">
            {r.incidents.map((i) => <li key={i.dappName + i.at}><b>{i.dappName}</b>: {i.status === "confirmed" ? "confirmed hack" : "suspected exploit"} on {date(i.at)} ({i.source}). {usd(i.exposedUsd)} of watched money across {i.orgs} treasur{i.orgs === 1 ? "y" : "ies"} sat in it.</li>)}
            {r.hacks.touchingWatched.filter((h) => !r.incidents.some((i) => i.dappName === h.name)).map((h) => <li key={h.name + h.date}><b>{h.name}</b> was hacked on {date(h.date)}{h.amountUsd ? ` for ${usd(h.amountUsd)}` : ""}. {usd(h.watchedUsd)} of watched money sits in an app of that name.</li>)}
          </ul>
        )}
      </section>

      <section className="method">
        <h2>How this was made</h2>
        <p>
          Treasury wallets come from DefiLlama&apos;s open-source treasury adapters. Each wallet&apos;s total and its positions inside apps come from the <a href="https://developers.zerion.io">Zerion API</a>, which labels every position with the app it sits in and the contract holding it. Who can upgrade those contracts is read on-chain and from Blockscout; audits, listing dates and hacks come from DefiLlama; exploit alerts come from Zerion price data checked against ETH.
        </p>
        <p className="small muted">EVM chains only. A snapshot, not live data, and not financial advice. Treasuries hold money outside the wallets listed, so shares are of watched money only.{url ? <> Permanent link: <a href={url}>{url}</a></> : null}</p>
        <p className="built">Built on the Zerion API · Fault Lines</p>
      </section>
    </article>
  );
}
