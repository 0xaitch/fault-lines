import { failure } from "@/lib/guard";
import { allAlerts, latestChecks } from "@/lib/detect/run";
import { allSecurity } from "@/lib/security/service";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { lastQuota } from "@/lib/zerion/client";

/** The exposure map, from cached scans only (no Zerion calls). */
export async function GET() {
  try {
    const watch = await watchlist();
    const snaps = await cachedSnapshots(watch);
    const rows = buildMap(watch, snaps);
    // health per app: an open alert beats the worst level of its watched tokens' last checks
    const [checks, alerts] = await Promise.all([latestChecks(), allAlerts()]);
    const health: Record<string, { level: string; note: string }> = {};
    const rank = { ok: 0, watch: 1, suspected: 2 } as const;
    for (const c of checks) {
      const h = health[c.dappId];
      if (!h || rank[c.level] > rank[h.level as keyof typeof rank]) health[c.dappId] = { level: c.level, note: c.reason };
    }
    for (const a of alerts.filter((x) => (x.status === "suspected" || x.status === "confirmed") && Date.now() - Date.parse(x.createdAt) < 7 * 86400_000)) {
      if (health[a.dappId]?.level !== "confirmed") health[a.dappId] = { level: a.status, note: a.reason };
    }
    const security: Record<string, { risk: number | null; label: string; partial: boolean; checkedAt: string }> = {};
    for (const s of await allSecurity()) security[s.dappId] = { risk: s.risk, label: s.label, partial: s.partial ?? s.contracts.length === 0, checkedAt: s.checkedAt };
    const oldest = [...snaps.values()].reduce<string | null>((o, s) => (!o || s.fetchedAt < o ? s.fetchedAt : o), null);
    return Response.json({
      rows,
      wallets: watch.length,
      orgs: new Set(watch.map((w) => w.org)).size,
      scanned: snaps.size,
      watchedUsd: [...snaps.values()].reduce((n, s) => n + s.totalUsd, 0),
      inAppsUsd: rows.reduce((n, r) => n + r.valueUsd, 0),
      oldest,
      sample: isSample(),
      quota: await lastQuota(),
      health,
      security,
    });
  } catch (err) {
    return failure("map", err);
  }
}
