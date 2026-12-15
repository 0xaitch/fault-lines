import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { allSecurity, assessApp, isFresh } from "@/lib/security/service";

const Body = z.object({ top: z.number().int().min(1).max(60).default(20), size: z.number().int().min(1).max(5).default(2), force: z.boolean().default(false) });

/**
 * Checks the next few of the map's top apps whose last check is older than 7 days. The map calls it
 * repeatedly (like the scan) so each request stays short. No Zerion requests.
 */
export async function POST(req: Request) {
  const denied = isSample() ? null : needsToken(req);
  if (denied) return denied;
  const { top, size, force } = Body.parse((await req.json().catch(() => ({}))) ?? {});
  try {
    const watch = await watchlist();
    const rows = buildMap(watch, await cachedSnapshots(watch)).slice(0, top);
    const done = new Map((await allSecurity()).map((s) => [s.dappId, s]));
    const due = rows.filter((r) => force ? !(done.get(r.dappId)?.checkedAt && Date.now() - Date.parse(done.get(r.dappId)!.checkedAt) < 10 * 60_000) : !isFresh(done.get(r.dappId) ?? null));
    const batch = due.slice(0, size);
    const checked = [];
    for (const r of batch) {
      const s = await assessApp(r.dappId, r.dappName);
      checked.push({ dappId: s.dappId, risk: s.risk, label: s.label, contracts: s.contracts.length });
    }
    return Response.json({ checked, remaining: due.length - batch.length, total: rows.length });
  } catch (err) {
    return failure("security-run", err);
  }
}
