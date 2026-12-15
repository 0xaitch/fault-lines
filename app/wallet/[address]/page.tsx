"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { WalletView } from "@/lib/radar/service";
import { addrLink, ago, api, pct, short, txLink, usd } from "../../_ui/client";
import { SampleBanner } from "../../_ui/sample-banner";

export default function WalletPage() {
  const { address } = useParams<{ address: string }>();
  const [v, setV] = useState<WalletView | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api<WalletView>(`/api/wallet/${address}`).then((d) => live && setV(d)).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [address]);

  const live = v?.approvals.filter((a) => a.status === "live") ?? [];
  const fixes = v ? [
    ...v.flags.filter((f) => f.level !== "info").map((f) => `- ${f.text}`),
    ...live.filter((a) => a.unlimited || a.atRiskUsd > 0).map((a) => `- Revoke ${a.unlimited ? "unlimited " : ""}${a.symbol} approval to ${a.spender} on ${a.chain}${a.dappName ? ` (given via ${a.dappName})` : ""}`),
  ] : [];

  async function copyFixes() {
    try {
      await navigator.clipboard.writeText(`Fixes for ${v?.org ?? address}:\n${fixes.join("\n")}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <>
      <SampleBanner show={!!v?.sample} />
      <main>
        <p className="small"><Link href="/wallet">← Another wallet</Link></p>
        <h1>{v?.org ?? "Wallet"} <span className="mono muted" style={{ fontSize: 16, fontWeight: 400 }}>{short(address)}</span></h1>
        {!v && !error && <p className="muted" role="status">Reading positions and approvals…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {v && (
          <>
            {v.notice && <p className="error" role="status">{v.notice}</p>}
            <div className="stats">
              <div><b>{usd(v.totalUsd)}</b><span>total</span></div>
              <div><b>{v.apps.length}</b><span>apps</span></div>
              <div><b>{v.approvals.length}</b><span>approvals found</span></div>
              <div><b>{live.length}</b><span>still live</span></div>
            </div>

            <div className="panel">
              <div className="row"><h2 className="grow" style={{ margin: 0 }}>What to fix</h2>
                {fixes.length > 0 && <button className="btn small" onClick={copyFixes}>{copied ? "Copied" : "Copy fix list"}</button>}
              </div>
              <ul className="flags">
                {v.flags.map((f, i) => <li key={i}><span className={f.level === "high" ? "tag bad" : f.level === "medium" ? "tag mid" : "tag ok"}>{f.level === "info" ? "ok" : f.level}</span> {f.text}</li>)}
              </ul>
            </div>

            <div className="panel scroll">
              <h2>Inside apps</h2>
              {v.apps.length === 0 ? <p className="muted">{v.notice ? "Not available until the daily allowance resets." : "No positions inside apps."}</p> : (
                <table className="stack">
                  <thead><tr><th>App</th><th>Value</th><th>Of this wallet</th><th>Chains</th><th /></tr></thead>
                  <tbody>{v.apps.map((a) => (
                    <tr key={a.dappId}>
                      <td><b>{a.dappName}</b></td>
                      <td className="n" data-l="Value">{usd(a.valueUsd)}</td>
                      <td className="n" data-l="Of this wallet">{pct(a.share)}</td>
                      <td className="small muted" data-l="Chains">{a.chains.join(", ")}</td>
                      <td><Link className="btn small ghost" href={`/drill/${encodeURIComponent(a.dappId)}`}>Drill</Link></td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>

            <div className="panel scroll">
              <h2>Approvals</h2>
              <p className="small muted">From Zerion&apos;s decoded history (latest 300 approval transactions), each checked on-chain now. &quot;Pullable&quot; is what the spender could move today: the smaller of the allowance and the wallet&apos;s balance.</p>
              {v.approvals.length === 0 ? <p className="muted">No token approvals found.</p> : (
                <table className="stack">
                  <thead><tr><th>Status</th><th>Token</th><th>Spender</th><th>Given via</th><th>Given</th><th>Pullable</th></tr></thead>
                  <tbody>{v.approvals.map((a) => {
                    const tx = txLink(a.chain, a.txHash);
                    const sp = addrLink(a.chain, a.spender);
                    return (
                      <tr key={`${a.chain}${a.tokenAddress}${a.spender}`}>
                        <td data-l="Status"><span className={a.status === "live" ? "tag bad" : a.status === "revoked" ? "tag ok" : "tag"}>{a.status}</span></td>
                        <td data-l="Token">{a.unlimited ? "Unlimited " : ""}{a.symbol} <span className="small muted">{a.chain}</span></td>
                        <td data-l="Spender" className="mono">{sp && !v.sample ? <a href={sp} target="_blank" rel="noreferrer">{short(a.spender)}</a> : short(a.spender)}</td>
                        <td data-l="Given via">{a.dappName ?? <span className="muted">unknown app</span>}</td>
                        <td data-l="Given">{tx && !v.sample ? <a href={tx} target="_blank" rel="noreferrer">{ago(a.minedAt)}</a> : ago(a.minedAt)}</td>
                        <td className="n" data-l="Pullable">{a.status === "live" ? usd(a.atRiskUsd) : "–"}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              )}
            </div>
          </>
        )}
      </main>
    </>
  );
}
