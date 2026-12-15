import { failure, needsToken } from "@/lib/guard";
import { allAlerts, latestChecks, watchedTokens } from "@/lib/detect/run";
import { listLeads } from "@/lib/bd/service";
import { buildDashboard } from "@/lib/dashboard/build";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { allSecurity } from "@/lib/security/service";
import { lastQuota } from "@/lib/zerion/client";

/** The dashboard, from cached data only (no Zerion calls). Pipeline figures need the access token. */
export async function GET(req: Request) {
  try {
    const unlocked = !needsToken(req);
    const watch = await watchlist();
    const snaps = await cachedSnapshots(watch);
    const [security, alerts, checks, tokens, leads, quota] = await Promise.all([
      allSecurity(), allAlerts(), latestChecks(), watchedTokens(), unlocked ? listLeads() : Promise.resolve(null), lastQuota(),
    ]);
    const dash = buildDashboard({
      now: Date.now(), rows: buildMap(watch, snaps), snaps: [...snaps.values()], wallets: watch.length,
      orgs: new Set(watch.map((w) => w.org)).size, security, alerts, checks, tokens, leads, quota,
    });
    return Response.json({ ...dash, sample: isSample() });
  } catch (err) {
    return failure("dashboard", err);
  }
}
