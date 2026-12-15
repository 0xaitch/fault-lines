"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Today, TodayItem } from "@/lib/today/build";
import { api, usd } from "../_ui/client";
import { Explain, PageHead } from "../_ui/kit";
import { SampleBanner } from "../_ui/sample-banner";

type Data = Today & { watchedUsd: number; inAppsUsd: number; orgs: number; sample: boolean };

const TONE: Record<TodayItem["tone"], string> = { crit: "tag bad", warn: "tag mid", accent: "tag accent", neutral: "tag" };
const SHOWN = 10;

function since(iso: string | null): string {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

function headline(d: Data): { title: string; sub: string } {
  const urgent = d.items.filter((i) => i.priority >= 70).length;
  const money = `${usd(d.watchedUsd)} watched across ${d.orgs} organisations`;
  if (d.counts.incidents) return { title: `${d.counts.incidents} incident${d.counts.incidents === 1 ? "" : "s"} on your map`, sub: `Start with who is exposed. ${money}.` };
  if (urgent) return { title: `${urgent} thing${urgent === 1 ? "" : "s"} need${urgent === 1 ? "s" : ""} you today`, sub: `No incidents. ${money}.` };
  if (d.items.length) return { title: "Nothing urgent today", sub: `A few things worth a look when you have time. ${money}.` };
  return { title: "All quiet", sub: `Nothing needs you right now. ${money}.` };
}

export default function TodayPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>("/api/today"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let live = true;
    api<Data>("/api/today").then((d) => live && setData(d), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  async function done(i: TodayItem) {
    if (!i.dismiss) return;
    // hide at once; the reload confirms
    setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== i.id) } : d));
    try {
      await api(`/api/leads/${i.dismiss.leadId}`, { method: "PATCH", body: { action: "dismiss", key: i.dismiss.key } });
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const h = data ? headline(data) : null;
  const items = data ? (all ? data.items : data.items.slice(0, SHOWN)) : [];

  return (
    <>
      <SampleBanner show={!!data?.sample} />
      <main>
        <PageHead eyebrow={date} title={h?.title ?? "Today"} sub={h?.sub ?? "Everything that needs you, from every part of Fault Lines, in one list."}>
          <Link className="btn ghost" href="/map">Exposure map</Link>
        </PageHead>
        {error && <p className="error" role="alert">{error}</p>}

        {data && (
          <div className="stats">
            <div className={data.counts.incidents ? "crit" : undefined}><b>{data.counts.incidents}</b><span>Incidents on the map</span></div>
            <div><b>{data.pipelineLocked ? "–" : data.counts.followups}</b><span>Follow-ups</span></div>
            <div><b>{data.counts.risks}</b><span>Risks to review</span></div>
            <div><b>{usd(data.inAppsUsd)}</b><span>Watched money inside apps</span></div>
          </div>
        )}

        {!data && !error && <div className="panel" style={{ padding: 28 }}><p className="muted" style={{ margin: 0 }} role="status">Gathering today&apos;s list…</p></div>}

        {data && data.items.length === 0 && (
          <div className="callout ok">
            <span className="dotlabel ok" style={{ color: "var(--ink)", fontWeight: 550 }}>All clear</span>
            <p className="muted">No incidents, follow-ups or risky concentrations. Good day to publish the <Link href="/report">contagion report</Link>.</p>
          </div>
        )}

        {data && data.items.length > 0 && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Needs you <span className="count">{data.items.length} · most urgent first</span></h2></div>
            <ol className="today">
              {items.map((i) => (
                <li key={i.id} className={i.tone === "crit" ? "hot" : undefined}>
                  <span className={TONE[i.tone]}>{i.label}</span>
                  <div className="today-body">
                    <Link className="name" href={i.href}>{i.title}</Link>
                    <p>{i.detail}</p>
                  </div>
                  <div className="today-act">
                    {i.at && <span className="small muted">{since(i.at)}</span>}
                    {i.dismiss && <button className="btn small quiet" onClick={() => done(i)}>Done</button>}
                    <Link className={i.tone === "crit" ? "btn small" : "btn small ghost"} href={i.href}>{i.action}</Link>
                  </div>
                </li>
              ))}
            </ol>
            {data.items.length > SHOWN && (
              <div className="panel-foot"><button className="btn quiet small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${data.items.length - SHOWN} more`}</button></div>
            )}
          </div>
        )}

        {data && data.upkeep.length > 0 && (
          <div className="panel flush">
            <div className="panel-head"><h2 className="grow">Keep the data fresh</h2></div>
            <ul className="list">
              {data.upkeep.map((u) => (
                <li key={u.id}>
                  <span className="dotlabel mid" />
                  <span className="grow small">{u.text}</span>
                  <Link className="btn small ghost" href={u.href}>{u.action}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Explain summary="How Today ranks things">
          <p>Incidents on your map come first, then hacks touching apps you hold money in, then the pipeline moments that matter most: incident follow-ups and organisations that just acted on your warning. After those: tokens drifting from ETH, follow-ups due, contracts a single key can upgrade, high-risk protocols, and treasuries with half their money in one risky app.</p>
          <p>Everything comes from cached data, so opening Today spends no Zerion requests. Chores, like stale scans, are listed apart so they never outrank a finding.</p>
        </Explain>
      </main>
    </>
  );
}
