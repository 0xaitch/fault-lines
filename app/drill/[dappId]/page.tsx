"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { opener } from "@/lib/radar/opener";
import { scoreExposure, type ScoreBreakdown } from "@/lib/radar/score";
import type { CheckedApproval, Exposure } from "@/lib/radar/types";
import type { ContractCandidate, ProtocolSecurity } from "@/lib/security/types";
import { addrLink, ago, api, pct, short, txLink, usd } from "../../_ui/client";
import { InfoTip, Distribution, Empty, Explain, fromControl, Icon, PageHead, RiskBadge, Ring } from "../../_ui/kit";
import { SampleBanner } from "../../_ui/sample-banner";

interface SecData { dappName: string; security: ProtocolSecurity | null; fresh: boolean; candidates?: ContractCandidate[]; opener: string | null; sample?: boolean }
const CHAINS = ["ethereum", "base", "arbitrum", "optimism", "polygon", "binance-smart-chain", "avalanche", "xdai", "linea", "scroll"];

interface DrillData { dappId: string; dappName: string; exposures: Exposure[]; scanned: number; wallets: number; sample: boolean }

const FACTOR_LABEL: Record<string, string> = {
  approvals: "Open approvals", security: "Protocol security", share: "Share of their money", dollars: "Dollar size", path: "How it's exposed", fit: "Fit with your firm",
};
const CONTROL_LABEL: Record<string, string> = { key: "Single key", multisig: "Multisig", timelock: "Timelock", governance: "Governance vote", contract: "Unidentified contract", unknown: "Unreadable", fixed: "Not upgradeable" };
const CONTROL_TONE: Record<string, string> = { key: "tag bad", multisig: "tag mid", contract: "tag mid", unknown: "tag", timelock: "tag", governance: "tag", fixed: "tag ok" };

export default function DrillPage() {
  return <Suspense><Drill /></Suspense>;
}

function Drill() {
  const { dappId } = useParams<{ dappId: string }>();
  const incident = useSearchParams().get("mode") === "incident";
  const [data, setData] = useState<DrillData | null>(null);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Record<string, CheckedApproval[] | "failed">>({});
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [sec, setSec] = useState<SecData | null>(null);
  const [secBusy, setSecBusy] = useState(false);
  const [secError, setSecError] = useState("");
  const [extra, setExtra] = useState({ chain: "ethereum", address: "" });
  const [inPipeline, setInPipeline] = useState<Record<string, string>>({});

  async function addLead(e: Exposure, message: string) {
    try {
      const r = await api<{ lead: { id: string } }>("/api/leads", { method: "POST", body: { kind: "org", name: e.org, dappId, dappName: data?.dappName ?? dappId, wallets: e.wallets, exposedUsd: e.exposedUsd, message, incident } });
      setInPipeline((p) => ({ ...p, [e.org]: r.lead.id }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    let live = true;
    api<SecData>(`/api/security/${encodeURIComponent(dappId)}`).then((d) => live && setSec(d), (e: Error) => live && setSecError(e.message));
    return () => { live = false; };
  }, [dappId]);

  async function checkSecurity(contract?: { chain: string; address: string }) {
    setSecBusy(true);
    setSecError("");
    try {
      setSec(await api<SecData>(`/api/security/${encodeURIComponent(dappId)}`, { method: "POST", body: contract ? { contract } : {} }));
      if (contract) setExtra((x) => ({ ...x, address: "" }));
    } catch (e) {
      setSecError((e as Error).message);
    }
    setSecBusy(false);
  }

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const d = await api<DrillData>(`/api/drill/${encodeURIComponent(dappId)}`);
        if (!live) return;
        setData(d);
        // check approvals wallet by wallet, three at a time, so rows fill in as results arrive
        const queue = d.exposures.flatMap((e) => e.wallets);
        const worker = async () => {
          for (let w = queue.shift(); w && live; w = queue.shift()) {
            try {
              const r = await api<{ approvals: CheckedApproval[] }>(`/api/approvals/${w}?dapp=${encodeURIComponent(dappId)}`);
              if (live) setChecks((c) => ({ ...c, [w]: r.approvals }));
            } catch {
              if (live) setChecks((c) => ({ ...c, [w]: "failed" }));
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [dappId]);

  const rows = useMemo(() => {
    if (!data) return [];
    return data.exposures.map((e) => {
      const per = e.wallets.map((w) => checks[w]);
      const done = per.every((c) => c !== undefined);
      const failed = per.some((c) => c === "failed");
      const approvals = done ? per.flatMap((c) => (Array.isArray(c) ? c : [])) : null;
      const s: ScoreBreakdown = scoreExposure(e, approvals, sec?.security ?? null);
      return { e, approvals, done, failed, s, message: opener(e, data.dappName, approvals, incident ? "incident" : "drill") };
    }).sort((a, b) => b.s.score - a.s.score);
  }, [data, checks, incident, sec]);

  const checked = data ? data.exposures.flatMap((e) => e.wallets).filter((w) => checks[w] !== undefined).length : 0;
  const totalWallets = data ? data.exposures.reduce((n, e) => n + e.wallets.length, 0) : 0;
  const atStake = rows.reduce((n, r) => n + r.e.exposedUsd, 0);
  const withLive = rows.filter((r) => r.approvals?.some((a) => a.status === "live")).length;
  const name = data?.dappName ?? sec?.dappName ?? dappId;

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead
          eyebrow={<><Link href="/map">Exposure map</Link><span aria-hidden>/</span><span>{incident ? "Incident" : "What-if"}</span></>}
          title={name}
          sub={incident ? "Under attack now. Organisations with live approvals can still be drained: reach them first." : "If this app were drained right now: who on your watchlist is exposed, how much of their money that is, and who can still be drained."}
        >
          {sec?.security && <RiskBadge label={sec.security.label} risk={sec.security.risk} partial={sec.security.partial} />}
          <a className="btn ghost" href="#security">Protocol security</a>
        </PageHead>

        {incident && (
          <div className="callout crit" role="note">
            <span className="tag bad">Incident</span>
            <p className="grow">{name} has an open exploit alert. Live approvals below can still be drained.</p>
            <Link className="btn small ghost" href="/alerts">See the alert</Link>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {data && (
          <div className="stats">
            <div><b>{rows.length}</b><span>Organisations exposed</span></div>
            <div><b>{usd(atStake)}</b><span>At stake</span></div>
            <div className={withLive ? "crit" : undefined}><b>{checked < totalWallets && !withLive ? "…" : withLive}</b><span>With live approvals</span></div>
            <div><b>{checked} / {totalWallets}</b><span>Wallets checked on-chain</span></div>
          </div>
        )}
        {data && data.scanned < data.wallets && (
          <p className="small muted">{data.wallets - data.scanned} watchlist wallets weren&apos;t scanned in the last day and aren&apos;t included. <Link href="/map">Scan from the map.</Link></p>
        )}
        {data && rows.length === 0 && <Empty title="No exposure">No one on your watchlist has money in this app.</Empty>}
        {rows.length > 0 && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Exposed organisations <span className="count">ranked by score</span> <InfoTip label="What do these columns mean?"><b>Exposed</b><span>Their money inside this app.</span><b>Of their money</b><span>That amount as a share of everything in their watched wallets.</span><b>Live approvals</b><span>Permissions their wallets gave this app’s contracts to move tokens, still active. If the app is hacked, those tokens can be drained even if nothing is deposited.</span><b>Score</b><span>0 to 100: how urgently to reach out. It weighs live approvals, protocol risk, share of their money, dollar size and how the money is held. Open a row to see the breakdown.</span></InfoTip></h2></div>
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Organisation</th><th className="n">Exposed</th><th>Of their money</th><th>Live approvals</th><th>Score</th><th aria-hidden /></tr></thead>
                <tbody>
                  {rows.map(({ e, approvals, done, failed, s, message }) => {
                    const live = (approvals ?? []).filter((a) => a.status === "live");
                    const isOpen = open === e.org;
                    const toggle = () => setOpen(isOpen ? null : e.org);
                    return (
                      <Fragment key={e.org}>
                        <tr className={`click${isOpen ? " open" : ""}${live.length ? " flag" : ""}`} onClick={(ev) => !fromControl(ev) && toggle()}>
                          <td><span className="name">{e.org}</span><span className="sub2">{e.wallets.length} wallet{e.wallets.length > 1 ? "s" : ""} · {e.types.join(", ")}</span></td>
                          <td className="n" data-l="Exposed">{usd(e.exposedUsd)}</td>
                          <td data-l="Of their money" style={{ minWidth: 110 }}>{pct(e.share)}<span className="meter" aria-hidden><i style={{ width: `${Math.min(100, e.share * 100)}%` }} /></span></td>
                          <td data-l="Live approvals">{!done ? <span className="dotlabel">Checking…</span> : live.length ? <span className="tag bad">{live.length} live · {usd(s.atRiskUsd)}</span> : <span className="dotlabel ok">None{failed ? " (some checks failed)" : ""}</span>}</td>
                          <td data-l="Score"><span className={`score ${!done ? "wait" : s.score >= 70 ? "hi" : ""}`}>{s.score}</span></td>
                          <td className="go"><button className="chev" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} details for ${e.org}`} onClick={toggle}>›</button></td>
                        </tr>
                        {isOpen && (
                          <tr className="detail">
                            <td colSpan={6}>
                              <div className="detail-grid">
                                <div>
                                  <h3>Positions in {data!.dappName}</h3>
                                  <ul>{e.positions.map((p, i) => <li key={i} className="row" style={{ gap: 8 }}><span className="grow">{p.name} <span className="muted">· {p.chain}</span></span><b style={{ fontWeight: 600 }}>{usd(p.valueUsd)}</b></li>)}</ul>
                                  <p className="small muted" style={{ marginTop: 8 }}>Wallets: {e.wallets.map((w, i) => <Fragment key={w}>{i ? ", " : ""}<Link href={`/wallet/${w}`} className="mono">{short(w)}</Link></Fragment>)}</p>
                                </div>
                                <div>
                                  <h3>Approvals given through {data!.dappName}</h3>
                                  {!approvals ? <p className="small muted">Checking…</p> : approvals.length === 0 ? <p className="small muted">None found in recent history.</p> : (
                                    <ul>
                                      {approvals.map((a) => {
                                        const link = txLink(a.chain, a.txHash);
                                        return (
                                          <li key={`${a.chain}${a.tokenAddress}${a.spender}`}>
                                            <span className={a.status === "live" ? "tag bad" : "tag"}>{a.status}</span>{" "}
                                            {a.unlimited ? "Unlimited" : a.allowance !== null ? a.allowance.toLocaleString(undefined, { maximumFractionDigits: 2 }) : ""} {a.symbol} to <span className="mono">{short(a.spender)}</span>
                                            <span className="sub2" style={{ display: "block" }}>{a.status === "live" ? <><b style={{ color: "var(--crit)" }}>{usd(a.atRiskUsd)} pullable</b> · </> : null}given {ago(a.minedAt)}{link && !data!.sample ? <> · <a href={link} target="_blank" rel="noreferrer">transaction</a></> : null}</span>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}
                                </div>
                                <div className="wide">
                                  <h3>Why this score</h3>
                                  <div className="parts">
                                    {s.parts.map((p) => (
                                      <Fragment key={p.factor}>
                                        <span className="part-l"><b>{FACTOR_LABEL[p.factor]}</b><small>{p.note}</small></span>
                                        <div className="track"><i style={{ width: `${p.weight ? (p.points / p.weight) * 100 : 0}%` }} /></div>
                                        <b>{Math.round(p.points)}/{Math.round(p.weight)}</b>
                                      </Fragment>
                                    ))}
                                  </div>
                                </div>
                                <div className="wide">
                                  <h3>First message</h3>
                                  <div className="draft">{message}</div>
                                  <div className="row" style={{ marginTop: 12 }}>
                                    <button className="btn small" onClick={() => copy(message, e.org)}>{copied === e.org ? "Copied" : "Copy message"}</button>
                                    {inPipeline[e.org] ? <Link className="btn small ghost" href={`/pipeline/${inPipeline[e.org]}`}>In pipeline <Icon name="arrow" size={14} /></Link> : <button className="btn small ghost" onClick={() => addLead(e, message)}>Add to pipeline</button>}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <SecurityPanel sec={sec} busy={secBusy} error={secError} extra={extra} setExtra={setExtra} onCheck={checkSecurity} copied={copied === "protocol"} onCopy={(t) => copy(t, "protocol")} name={name} />
        <Explain>
          <p>Approvals are read from Zerion&apos;s decoded transaction history and confirmed live on-chain right now. &quot;Pullable&quot; is what the spender could move today: the smaller of the allowance and the wallet&apos;s balance.</p>
          <p>The score weighs live approvals, how safely the protocol is run, the share of the organisation&apos;s own money, dollar size, how the money is exposed and fit with your firm.</p>
        </Explain>
      </main>
    </>
  );
}

function SecurityPanel({ sec, busy, error, extra, setExtra, onCheck, copied, onCopy, name }: {
  sec: SecData | null; busy: boolean; error: string; extra: { chain: string; address: string };
  setExtra: (x: { chain: string; address: string }) => void; onCheck: (c?: { chain: string; address: string }) => void;
  copied: boolean; onCopy: (t: string) => void; name: string;
}) {
  const s = sec?.security ?? null;
  return (
    <section id="security" className="panel flush" aria-labelledby="sec-h" style={{ marginTop: 24, scrollMarginTop: 80 }}>
      <div className="panel-head">
        <h2 id="sec-h" className="grow">Protocol security {s && <span className="count">checked {ago(s.checkedAt)}</span>}</h2>
        <button className="btn small ghost" onClick={() => onCheck()} disabled={busy}>{busy ? "Checking…" : s ? "Check again" : "Check now"}</button>
      </div>
      {s && <Verdict s={s} />}
      <div style={{ padding: "16px 20px", borderTop: s ? "1px solid var(--line)" : undefined }}>
        {error && <p className="error" role="alert">{error}</p>}
        {!s && sec && <p className="muted" style={{ margin: 0 }}>Not checked yet{sec.candidates?.length ? `. ${sec.candidates.length} contract${sec.candidates.length > 1 ? "s" : ""} found to check.` : ". No contracts found yet: add one below, or rescan to pick up pool addresses."}</p>}
        {s && (
          <div className="detail-grid" style={{ paddingTop: 0 }}>
            <div className="wide">
              <h3>Risk factors</h3>
              <div className="parts">
                {s.factors.map((f) => (
                  <Fragment key={f.key}>
                    <span className="part-l"><b>{f.label}</b><small>{f.note}</small></span>
                    <div className="track">{f.points !== null && <i style={{ width: `${f.weight ? (f.points / f.weight) * 100 : 0}%` }} />}</div>
                    <b>{f.points === null ? "–" : `${Math.round(f.points)}/${f.weight}`}</b>
                  </Fragment>
                ))}
              </div>
              {s.partial && <p className="small muted" style={{ marginTop: 8 }}>Estimate from track record only: no contracts could be read.</p>}
            </div>
            <div className="wide">
              <h3>Contracts <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>· who can change the code</span></h3>
              {s.contracts.length === 0 ? <p className="small muted">None found on chains we can read.</p> : (
                <ul className="flags small">
                  {s.contracts.map((c) => {
                    const link = s.sample ? null : addrLink(c.chain, c.address);
                    const last = c.upgrades?.[0];
                    return (
                      <li key={c.chain + c.address} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                        <span className={CONTROL_TONE[c.control.kind] ?? "tag"} style={{ minWidth: 120 }}>{CONTROL_LABEL[c.control.kind] ?? c.control.kind}</span>
                        <div className="grow" style={{ flexBasis: 300 }}>
                          <b style={{ fontWeight: 600 }}>{c.name ?? "Unnamed contract"}</b> <span className="muted">· {c.chain} · </span>{link ? <a className="mono" href={link} target="_blank" rel="noreferrer">{short(c.address)}</a> : <span className="mono">{short(c.address)}</span>}
                          {c.verified === false && <span className="chip bad" style={{ marginLeft: 8 }}>unverified source</span>}
                          {c.control.path.length > 0 && <div className="muted">{c.control.path.join(" → ")}</div>}
                          <div className="muted">{c.why}{c.upgrades === null ? " · upgrade history not readable" : c.control.kind !== "fixed" ? ` · ${c.upgrades.length} upgrade${c.upgrades.length === 1 ? "" : "s"}${last ? `, last ${ago(last.at)}` : ""}` : ""}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {(s.hacks.length > 0 || s.llama) && (
              <div className="wide">
                <h3>Track record</h3>
                <p className="small" style={{ margin: 0 }}>
                  {s.llama ? <>DefiLlama lists <b>{s.llama.name}</b>{s.llama.category ? `, ${s.llama.category}` : ""}{s.llama.audits !== null ? `, ${s.llama.audits} audit${s.llama.audits === 1 ? "" : "s"}` : ""}{s.llama.forkedFrom.length ? `, forked from ${s.llama.forkedFrom.join(", ")}` : ""}. </> : null}
                  {s.llama?.auditLinks.map((l, i) => <Fragment key={l}><a href={l} target="_blank" rel="noreferrer">audit {i + 1}</a>{" "}</Fragment>)}
                </p>
                {s.hacks.length > 0 && <div className="chips">{s.hacks.map((h) => <span key={h.name + h.date} className="chip bad">{h.name} · {new Date(h.date).getFullYear()}{h.amountUsd ? ` · ${usd(h.amountUsd)}` : ""}</span>)}</div>}
              </div>
            )}
            {sec?.opener && (
              <div className="wide">
                <h3>Message to the {name} team</h3>
                <div className="draft">{sec.opener}</div>
                <button className="btn small" style={{ marginTop: 12 }} onClick={() => onCopy(sec.opener!)}>{copied ? "Copied" : "Copy message"}</button>
              </div>
            )}
          </div>
        )}
      </div>
      {sec && !sec.sample && (
        <details className="explain" style={{ margin: 0, padding: "12px 20px", borderTop: "1px solid var(--line)", background: "var(--soft)" }}>
          <summary>Add a contract of this app</summary>
          <form className="row" style={{ alignItems: "flex-end", marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); onCheck(extra); }}>
            <div style={{ flex: "1 1 150px" }}>
              <label htmlFor="c-chain">Chain</label>
              <select id="c-chain" value={extra.chain} onChange={(e) => setExtra({ ...extra, chain: e.target.value })}>{CHAINS.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div style={{ flex: "3 1 280px" }}>
              <label htmlFor="c-addr">Contract address</label>
              <input id="c-addr" className="mono" value={extra.address} onChange={(e) => setExtra({ ...extra, address: e.target.value })} placeholder="0x…" pattern="0x[0-9a-fA-F]{40}" required />
            </div>
            <button className="btn ghost" disabled={busy}>Add and check</button>
          </form>
          <p style={{ marginTop: 8 }}>Contracts come from where watched positions sit (Zerion&apos;s pool address) and the spenders wallets approved through the app. Read from the chain, Blockscout and DefiLlama; no Zerion requests.</p>
        </details>
      )}
    </section>
  );
}

const VERDICT_TONE: Record<string, { cls: string; color: string }> = {
  high: { cls: "bad", color: "var(--crit)" }, medium: { cls: "mid", color: "var(--warn)" }, low: { cls: "ok", color: "var(--ok)" }, unknown: { cls: "", color: "var(--faint)" },
};
// who controls upgrades, riskiest first; tones follow the status palette
const CONTROL_PARTS: { kind: string; label: string; color: string }[] = [
  { kind: "key", label: "Single key", color: "var(--crit)" }, { kind: "multisig", label: "Multisig", color: "var(--warn)" },
  { kind: "contract", label: "Unidentified", color: "var(--faint)" }, { kind: "unknown", label: "Unreadable", color: "var(--faint)" },
  { kind: "timelock", label: "Timelock", color: "var(--info)" }, { kind: "governance", label: "Governance", color: "var(--info)" },
  { kind: "fixed", label: "Not upgradeable", color: "var(--ok)" },
];

/** The protocol's verdict at a glance: score ring, verdict line, contracts by control, key facts. */
function Verdict({ s }: { s: ProtocolSecurity }) {
  const t = VERDICT_TONE[s.label] ?? VERDICT_TONE.unknown;
  const worst = s.factors.find((f) => f.key === "control");
  const upgrades = s.contracts.reduce((n, c) => n + (c.upgrades?.length ?? 0), 0);
  const chains = [...new Set(s.contracts.map((c) => c.chain))];
  const partial = s.partial ?? s.contracts.length === 0;
  const summary = partial
    ? "No contracts could be read, so this is an estimate from audits, age and past hacks."
    : worst?.note ? `Worst control: ${worst.note}.` : "";
  return (
    <div className="verdict">
      <div className="verdict-main">
        <Ring value={s.risk} caption="risk" tone={t.color} />
        <div>
          <p className="verdict-label">Protocol verdict{partial ? " · estimate" : ""}</p>
          <p className={`verdict-title ${t.cls}`}>{s.label === "unknown" ? "Not enough data" : `${s.label.charAt(0).toUpperCase()}${s.label.slice(1)} risk`}</p>
          <p className="small muted" style={{ margin: 0 }}>{summary}</p>
        </div>
        {s.contracts.length > 0 && (
          <Distribution label="Contracts by who can upgrade them" total={`${s.contracts.length} read`}
            parts={CONTROL_PARTS.map((p) => { const n = s.contracts.filter((c) => c.control.kind === p.kind).length; return { key: p.kind, label: p.label, value: n, shown: String(n), color: p.color }; })} />
        )}
      </div>
      <dl className="verdict-side kv">
        <dt>Contracts read</dt><dd>{s.contracts.length}</dd>
        <dt>Chains</dt><dd>{chains.length ? chains.join(", ") : "–"}</dd>
        <dt>Upgrades seen</dt><dd>{s.contracts.length ? upgrades : "–"}</dd>
        <dt>Audits listed</dt><dd>{s.llama?.audits ?? "–"}</dd>
        <dt>Past hacks</dt><dd style={s.hacks.length ? { color: "var(--crit)" } : undefined}>{s.hacks.length}</dd>
        <dt>Listed since</dt><dd>{s.llama?.listedAt ? new Date(s.llama.listedAt).getFullYear() : "–"}</dd>
        <dt>Checked</dt><dd>{ago(s.checkedAt)}</dd>
      </dl>
    </div>
  );
}
