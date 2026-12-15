import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { sameProtocol } from "@/lib/detect/confirm";
import { llamaHacks } from "@/lib/detect/llama";
import { allAlerts, intervalMinutes, lastRun, latestChecks, runDetection, watchedTokens } from "@/lib/detect/run";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { lastQuota } from "@/lib/zerion/client";
import { incidentProgress } from "@/lib/bd/logic";
import { listLeads } from "@/lib/bd/service";

const Body = z.object({ force: z.boolean().default(false) });

/**
 * Runs one detection pass. Called by the Alerts page ("Check now", or every few minutes while it's
 * open) and, once deployed, by a scheduler (see supabase/migrations/0002_detection.sql).
 * Without force, a run within DETECT_INTERVAL_MINUTES of the last one is skipped.
 */
export async function POST(req: Request) {
  const denied = isSample() ? null : needsToken(req);
  if (denied) return denied;
  const { force } = Body.parse((await req.json().catch(() => ({}))) ?? {});
  try {
    return Response.json(await runDetection(force));
  } catch (err) {
    return failure("detect", err);
  }
}

/** Everything the Alerts page shows. No Zerion calls; DefiLlama's hack list is cached 30 minutes. */
export async function GET() {
  try {
    const [tokens, checks, alerts, run, hacks, watch] = await Promise.all([watchedTokens(), latestChecks(), allAlerts(), lastRun(), llamaHacks(), watchlist()]);
    const rows = buildMap(watch, await cachedSnapshots(watch));
    const recent = hacks
      .filter((h) => Date.now() - h.date * 1000 < 30 * 86400_000)
      .sort((a, b) => b.date - a.date)
      .slice(0, 12)
      .map((h) => {
        const row = rows.find((r) => sameProtocol(h.name, r.dappName));
        return { name: h.name, date: new Date(h.date * 1000).toISOString(), amountUsd: h.amount ?? null, technique: h.technique ?? null, chains: h.chain ?? [], onMap: row ? { dappId: row.dappId, dappName: row.dappName, valueUsd: row.valueUsd } : null };
      });
    const interval = intervalMinutes();
    const runsPerDay = Math.floor(1440 / interval);
    return Response.json({
      tokens, checks, alerts, lastRun: run, recentHacks: recent, intervalMinutes: interval,
      cost: { perRun: tokens.length + 1, runsPerDay, perDay: (tokens.length + 1) * runsPerDay },
      quota: await lastQuota(), sample: isSample(),
      pipeline: incidentProgress(await listLeads()), // counts only, no contact details
      apps: rows.slice(0, 40).map((r) => ({ dappId: r.dappId, dappName: r.dappName, valueUsd: r.valueUsd })),
    });
  } catch (err) {
    return failure("detect", err);
  }
}
