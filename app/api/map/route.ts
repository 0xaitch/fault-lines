import { failure } from "@/lib/guard";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { lastQuota } from "@/lib/zerion/client";

/** The exposure map, from cached scans only (no Zerion calls). */
export async function GET() {
  try {
    const watch = await watchlist();
    const snaps = await cachedSnapshots(watch);
    const rows = buildMap(watch, snaps);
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
    });
  } catch (err) {
    return failure("map", err);
  }
}
