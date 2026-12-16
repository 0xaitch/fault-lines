"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { addrLink, ago, api, short, usd } from "../_ui/client";
import { Icon, PageHead, RiskBadge } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

interface Entry {
  dappId: string; dappName: string; valueUsd: number; orgs: number; chains: string[];
  listing: { name: string; category: string | null; description: string | null; website: string | null; x: string | null; github: string[]; audits: string[]; defillama: string | null } | null;
  security: { label: string; risk: number | null; partial: boolean; checkedAt: string; hacks: number; contracts: { name: string | null; chain: string; address: string; control: string }[] } | null;
}

export default function DocsPage() {
  return <Suspense><Docs /></Suspense>;
}

function Docs() {
  const router = useRouter();
  const tab = useSearchParams().get("tab") === "protocols" ? "protocols" : "guide";
  const set = (t: string) => router.replace(t === "guide" ? "/docs" : `/docs?tab=${t}`, { scroll: false });
  return (
    <main>
      <PageHead eyebrow="Data" title="Docs" sub={tab === "guide" ? "How Fault Lines works: what each screen answers, how every score is built, where the data comes from, and its limits." : "Reference links for every protocol on your map, with what our own security check found."} />
      <div className="segmented" role="tablist" aria-label="Docs sections">
        <button role="tab" aria-selected={tab === "guide"} onClick={() => set("guide")}>Fault Lines</button>
        <button role="tab" aria-selected={tab === "protocols"} onClick={() => set("protocols")}>Protocols</button>
      </div>
      {tab === "guide" ? <Guide /> : <Directory />}
    </main>
  );
}

/* ---------------- protocol directory ---------------- */

function Directory() {
  const [data, setData] = useState<{ protocols: Entry[]; sample: boolean } | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    api<{ protocols: Entry[]; sample: boolean }>("/api/docs/protocols").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);
  const list = (data?.protocols ?? []).filter((p) => !q || `${p.dappName} ${p.listing?.name ?? ""} ${p.listing?.category ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <div className="row" style={{ marginBottom: 16 }}>
        <span className="grow small muted">{data ? `${data.protocols.length} protocols on your map, largest watched money first. Links come from each protocol's DefiLlama listing.` : "Loading…"}</span>
        <div style={{ width: 260 }}>
          <label htmlFor="dq" className="sr">Filter protocols</label>
          <input id="dq" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name or category…" />
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cards">
        {list.map((p) => {
          const l = p.listing;
          const s = p.security;
          return (
            <article key={p.dappId} className="panel doc-card">
              <header className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                <span className="avatar" aria-hidden>{p.dappName.slice(0, 2)}</span>
                <div className="grow">
                  <h2 style={{ margin: 0 }}>{p.dappName}</h2>
                  <span className="small muted">{[l?.category, p.chains.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}</span>
                </div>
                {s ? <RiskBadge label={s.label} risk={s.risk} partial={s.partial} /> : <span className="dotlabel">Not checked</span>}
              </header>
              {l?.description && <p className="doc-desc">{l.description}</p>}
              {!l && <p className="doc-desc muted">No DefiLlama listing matched this app, so there are no reference links yet.</p>}
              {l && (
                <div className="links">
                  {l.website && <a href={l.website} target="_blank" rel="noreferrer">Website <Icon name="external" size={12} /></a>}
                  {l.audits.length > 0 && <a href={l.audits[0]} target="_blank" rel="noreferrer">{l.audits.length === 1 ? "Audit" : `Audits (${l.audits.length})`} <Icon name="external" size={12} /></a>}
                  {l.github[0] && <a href={l.github[0]} target="_blank" rel="noreferrer">GitHub <Icon name="external" size={12} /></a>}
                  {l.x && <a href={l.x} target="_blank" rel="noreferrer">X <Icon name="external" size={12} /></a>}
                  {l.defillama && <a href={l.defillama} target="_blank" rel="noreferrer">DefiLlama <Icon name="external" size={12} /></a>}
                </div>
              )}
              {l && l.audits.length > 1 && (
                <details className="explain" style={{ marginTop: 8 }}>
                  <summary>All audit links</summary>
                  <div><ul style={{ margin: 0, paddingLeft: 16 }}>{l.audits.map((a) => <li key={a}><a href={a} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>{a.replace(/^https:\/\//, "")}</a></li>)}</ul></div>
                </details>
              )}
              <div className="doc-foot">
                <div className="small">
                  <b style={{ fontWeight: 600 }}>{usd(p.valueUsd)}</b> <span className="muted">watched · {p.orgs} org{p.orgs === 1 ? "" : "s"}</span>
                  {s && <span className="muted"> · checked {ago(s.checkedAt)}{s.hacks ? ` · ${s.hacks} past hack${s.hacks === 1 ? "" : "s"}` : ""}</span>}
                </div>
                {s && s.contracts.length > 0 && (
                  <ul className="contracts">
                    {s.contracts.map((c) => {
                      const link = data?.sample ? null : addrLink(c.chain, c.address);
                      return <li key={c.chain + c.address}><span>{c.name ?? "Contract"}</span> {link ? <a className="mono" href={link} target="_blank" rel="noreferrer">{short(c.address)}</a> : <span className="mono">{short(c.address)}</span>} <span className="muted">· {c.control}</span></li>;
                    })}
                  </ul>
                )}
                {s && s.contracts.length === 0 && <p className="small muted" style={{ margin: "6px 0 0" }}>No contracts read yet: the risk is an estimate from track record.</p>}
                <Link className="btn small ghost" style={{ marginTop: 10 }} href={`/drill/${encodeURIComponent(p.dappId)}`}>Exposure and security <Icon name="arrow" size={13} /></Link>
              </div>
            </article>
          );
        })}
      </div>
      {data && list.length === 0 && <p className="muted">No protocol matches that filter.</p>}
    </>
  );
}

/* ---------------- Fault Lines guide ---------------- */

const TOC = [
  ["overview", "Overview"], ["screens", "Screens"], ["exposure", "Exposure score"], ["risk", "Protocol risk"],
  ["detection", "Exploit detection"], ["pipeline", "Pipeline and activity"], ["sources", "Data sources and cost"], ["limits", "Limits"],
] as const;

function Guide() {
  return (
    <div className="guide">
      <nav className="toc" aria-label="On this page">
        <p className="nav-label" style={{ padding: "0 0 8px" }}>On this page</p>
        {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </nav>
      <article className="prose">
        <section id="overview">
          <h2>Overview</h2>
          <p>Fault Lines watches a list of DAO, protocol and fund treasury wallets and turns the usual question around. Instead of &ldquo;what does this wallet hold?&rdquo;, it asks: <b>pick any DeFi app, and who on the list would be hurt if it broke right now?</b></p>
          <p>It answers with three layers: where the money sits (exposure), whether it can still be pulled out (live token approvals), and how safely each app is run (who can change its code, audits, past hacks). Findings turn into ranked conversations: a first message, a pipeline, and follow-ups triggered by what the wallets do on-chain.</p>
        </section>

        <section id="screens">
          <h2>Screens</h2>
          <dl>
            <dt><Link href="/">Dashboard</Link></dt><dd>The home page. Watched-money risk on a gauge, coverage rings (how much is measured rather than guessed), a risk × exposure chart, the largest exposures, money by chain and position type, who can upgrade the contracts, detection, pipeline and Zerion quota.</dd>
            <dt><Link href="/today">Today</Link></dt><dd>Everything that needs you, ranked: incidents, hacks touching your map, pipeline moments, single-key contracts, high-risk protocols, concentrated treasuries. Chores are listed apart.</dd>
            <dt><Link href="/map">Exposure map</Link></dt><dd>Watched money by app, with each app&apos;s health and protocol risk. Open an app to drill in.</dd>
            <dt>Drill</dt><dd>One app: every exposed organisation, ranked by score, with positions, live approvals, the score breakdown and a first message. Incident mode when the app has an open exploit alert.</dd>
            <dt><Link href="/alerts">Alerts</Link></dt><dd>Price and peg checks on each app&apos;s tokens, confirmed against DefiLlama&apos;s hack list.</dd>
            <dt><Link href="/protocols">Protocol leads</Link></dt><dd>Protocols whose setup puts other teams&apos; money at risk, ranked by risk weighted by the money inside.</dd>
            <dt><Link href="/pipeline">Pipeline</Link></dt><dd>Leads by stage, what to do next, and reach per incident.</dd>
            <dt><Link href="/watchlist">Watchlist</Link> and <Link href="/wallet">Wallet lookup</Link></dt><dd>The wallets watched, and a full view of any single wallet.</dd>
            <dt><Link href="/report">Report</Link> and <Link href="/demo">Demo script</Link></dt><dd>A public contagion snapshot under a permanent link, and a five-minute walkthrough.</dd>
          </dl>
        </section>

        <section id="exposure">
          <h2>Exposure score</h2>
          <p>Each organisation exposed to an app gets a score from 0 to 100. Higher means a more urgent, more useful conversation.</p>
          <table className="doc-table">
            <thead><tr><th>Factor</th><th className="n">Weight</th><th>What it measures</th></tr></thead>
            <tbody>
              <tr><td>Open approvals</td><td className="n">25</td><td>Approvals given through the app that are still live on-chain, and how much they could pull today</td></tr>
              <tr><td>Protocol security</td><td className="n">25</td><td>The app&apos;s protocol risk (below)</td></tr>
              <tr><td>Share of their money</td><td className="n">20</td><td>How much of what the organisation&apos;s watched wallets hold sits in the app (counted before debts, so borrowing can&apos;t push it past 100%)</td></tr>
              <tr><td>Dollar size</td><td className="n">15</td><td>The exposure in dollars</td></tr>
              <tr><td>Fit with your firm</td><td className="n">10</td><td>Neutral until a firm profile is connected</td></tr>
              <tr><td>How it&apos;s exposed</td><td className="n">5</td><td>Locked inside the app versus merely holding its token</td></tr>
            </tbody>
          </table>
          <p className="small muted">A factor that can&apos;t be measured yet is left out and the others are scaled up to 100. Loans are never counted: debt isn&apos;t money at risk. &ldquo;Pullable&rdquo; is the smaller of the allowance and the wallet&apos;s balance.</p>
        </section>

        <section id="risk">
          <h2>Protocol risk</h2>
          <p>Each app gets a risk score from 0 to 100: <b>high</b> from 55, <b>medium</b> from 30, otherwise <b>low</b>.</p>
          <table className="doc-table">
            <thead><tr><th>Factor</th><th className="n">Weight</th><th>Source</th></tr></thead>
            <tbody>
              <tr><td>Who can change the code</td><td className="n">35</td><td>On-chain: proxy admin slots followed to the key, multisig, timelock or vote behind them</td></tr>
              <tr><td>Hack record</td><td className="n">20</td><td>DefiLlama&apos;s hack list</td></tr>
              <tr><td>Recent upgrades</td><td className="n">15</td><td>Blockscout upgrade history</td></tr>
              <tr><td>Audits</td><td className="n">15</td><td>DefiLlama listing</td></tr>
              <tr><td>Time live</td><td className="n">10</td><td>DefiLlama listing date</td></tr>
              <tr><td>Verified source</td><td className="n">5</td><td>Blockscout</td></tr>
            </tbody>
          </table>
          <p>Who controls upgrades, from riskiest: a single key; a Safe with 2 or fewer signers needed (or 3 or fewer owners) and no timelock; an unidentified or unreadable upgrader; a larger Safe with no timelock; a timelock under 48 hours; a governance vote; a timelock of 48 hours or more; not upgradeable at all.</p>
          <p>Contracts come from where watched positions sit (Zerion&apos;s pool address), the spenders wallets approved through the app, and any added by hand, up to six per app. <b>When no contract can be read, the score is an estimate from track record alone</b> and is shown with an outlined badge; such protocols rank lower as leads.</p>
        </section>

        <section id="detection">
          <h2>Exploit detection</h2>
          <p>Each watched token is checked against ETH over the last hour, so a market-wide move doesn&apos;t raise an alarm.</p>
          <ul>
            <li><b>Suspected exploit:</b> down 25% or more in an hour and at least 20 points worse than ETH. <b>Watch:</b> down 12% and 10 points worse.</li>
            <li><b>Pegged tokens</b> (receipt or wrapped tokens meant to hold $1 or 1 ETH): suspected at 3% under the peg after being within 1% earlier in the day; watch at 1%.</li>
            <li>An alert is <b>confirmed</b> when the app appears on DefiLlama&apos;s hack list, and marked unconfirmed after three days without it. A hack listed in the last week on an app on your map opens an alert even with no price signal.</li>
          </ul>
        </section>

        <section id="pipeline">
          <h2>Pipeline and on-chain activity</h2>
          <p>After you contact an organisation, its wallets are watched for revokes, withdrawals from the app, other moves through it, and transfers over $50K out. Activity arrives through a Zerion webhook (free plan: one subscription of 5 wallets for 7 days, re-synced from the Pipeline page) or a manual Check activity on each lead.</p>
          <p>What to do next is ranked: an incident at their app, then their wallet acting after your message, then a follow-up date you set, then a thread gone quiet for three days, then leads not yet contacted.</p>
        </section>

        <section id="sources">
          <h2>Data sources and cost</h2>
          <table className="doc-table">
            <thead><tr><th>Source</th><th>Used for</th><th>Cost</th></tr></thead>
            <tbody>
              <tr><td>Zerion API</td><td>Wallet totals, positions inside apps, decoded approval history, price charts, transaction webhooks</td><td>Scans cached 24 hours; approvals 6 hours. One app-positions request per wallet scanned.</td></tr>
              <tr><td>Public RPC and Blockscout</td><td>Live allowances and balances, proxy admins, Safes, timelocks, upgrade history, verified source</td><td>Free</td></tr>
              <tr><td>DefiLlama</td><td>Treasury wallets, protocol listings, audits, hack list, reference links</td><td>Free; cached 30 minutes to 6 hours</td></tr>
            </tbody>
          </table>
          <p className="small muted">Today, the map, protocol leads, the report and this page read cached data only and spend no Zerion requests.</p>
        </section>

        <section id="limits">
          <h2>Limits</h2>
          <ul>
            <li>EVM chains only. Contract control can be read on Ethereum, Base, Arbitrum, Optimism, Gnosis, Polygon and Scroll.</li>
            <li>Shares are of watched money only: treasuries hold money outside the wallets listed.</li>
            <li>Detection works on price, so it catches an exploit minutes to an hour after it starts, not during it.</li>
            <li>Upgrade history may be incomplete where an explorer keeps only recent logs.</li>
            <li>Nothing here is financial advice, and messages are drafts: check the finding before sending.</li>
          </ul>
        </section>
      </article>
    </div>
  );
}
