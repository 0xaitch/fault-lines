import { failure } from "@/lib/guard";
import { exposuresFor } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";

/** What-if drill, step one: who on the watchlist has money in this app (from cached scans). */
export async function GET(_req: Request, ctx: RouteContext<"/api/drill/[dappId]">) {
  const { dappId } = await ctx.params;
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(dappId)) return Response.json({ error: "Unknown app" }, { status: 400 });
  try {
    const watch = await watchlist();
    const snaps = await cachedSnapshots(watch);
    const exposures = exposuresFor(dappId, watch, snaps);
    const dappName = exposures[0]?.positions[0]?.dappName ?? dappId;
    return Response.json({ dappId, dappName, exposures, scanned: snaps.size, wallets: watch.length, sample: isSample() });
  } catch (err) {
    return failure("drill", err);
  }
}
