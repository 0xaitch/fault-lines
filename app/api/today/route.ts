import { failure, needsToken } from "@/lib/guard";
import { llamaHacks } from "@/lib/detect/llama";
import { allAlerts, intervalMinutes, lastRun, latestChecks, watchedTokens } from "@/lib/detect/run";
import { allNudges, listLeads } from "@/lib/bd/service";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { allSecurity } from "@/lib/security/service";
import { buildToday } from "@/lib/today/build";

/**
 * The Today view, from cached data only: no Zerion requests (DefiLlama's hack list is cached 30 minutes).
 * Pipeline items carry lead names, so they are included only with the access token.
 */
export async function GET(req: Request) {
  try {
    const unlocked = !needsToken(req);
    const watch = await watchlist();
    const snaps = await cachedSnapshots(watch);
    const [alerts, checks, hacks, security, tokens, run, nudges, leads] = await Promise.all([
      allAlerts(), latestChecks(), llamaHacks().catch(() => []), allSecurity(), watchedTokens(), lastRun(),
      unlocked ? allNudges() : Promise.resolve(null), unlocked ? listLeads() : Promise.resolve(null),
    ]);
    const rows = buildMap(watch, snaps);
    const today = buildToday({
      now: Date.now(), rows, alerts, checks, hacks, security, nudges, leads,
      wallets: watch.length, scanned: snaps.size, tokens: tokens.length, lastRunAt: run?.at ?? null, intervalMinutes: intervalMinutes(),
    });
    return Response.json({
      ...today,
      watchedUsd: [...snaps.values()].reduce((n, s) => n + s.totalUsd, 0),
      inAppsUsd: rows.reduce((n, r) => n + r.valueUsd, 0),
      orgs: new Set(watch.map((w) => w.org)).size,
      sample: isSample(),
    });
  } catch (err) {
    return failure("today", err);
  }
}
