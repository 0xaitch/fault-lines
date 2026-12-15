import { z } from "zod";
import { failure, limited, needsToken } from "@/lib/guard";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { protocolOpener } from "@/lib/security/grade";
import { addManualContract, assessApp, cachedSecurity, candidates, isFresh, nameOf } from "@/lib/security/service";

const APP = /^[A-Za-z0-9._-]{1,100}$/;

async function context(dappId: string) {
  const watch = await watchlist();
  const row = buildMap(watch, await cachedSnapshots(watch)).find((r) => r.dappId === dappId) ?? null;
  return { dappName: row?.dappName ?? (await nameOf(dappId)), watched: { valueUsd: row?.valueUsd ?? 0, orgs: row?.orgs ?? 0 } };
}

/** The last security check of an app (no new reads), with the contracts a new check would cover. */
export async function GET(_req: Request, ctx: RouteContext<"/api/security/[dappId]">) {
  const { dappId } = await ctx.params;
  if (!APP.test(dappId)) return Response.json({ error: "Unknown app" }, { status: 400 });
  try {
    const [security, cands, c] = await Promise.all([cachedSecurity(dappId), isSample() ? Promise.resolve([]) : candidates(dappId), context(dappId)]);
    return Response.json({
      dappId, ...c, security, fresh: isFresh(security), candidates: cands,
      opener: security ? protocolOpener(security, c.watched) : null, sample: isSample(),
    });
  } catch (err) {
    return failure("security", err);
  }
}

const Body = z.object({
  contract: z.object({ chain: z.string().regex(/^[a-z0-9-]{2,40}$/), address: z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/) }).optional(),
});

/** Check the app now (Blockscout, public RPC and DefiLlama; no Zerion requests). Optionally add a contract first. */
export async function POST(req: Request, ctx: RouteContext<"/api/security/[dappId]">) {
  const denied = isSample() ? null : needsToken(req);
  if (denied) return denied;
  const slow = limited(req, "security", 10);
  if (slow) return slow;
  const { dappId } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!APP.test(dappId) || !parsed.success) return Response.json({ error: "Check the app, chain and address" }, { status: 400 });
  try {
    if (parsed.data.contract && !isSample()) await addManualContract(dappId, { ...parsed.data.contract, why: "added by hand", valueUsd: 0 });
    const c = await context(dappId);
    const security = await assessApp(dappId, c.dappName);
    return Response.json({ dappId, ...c, security, fresh: true, opener: protocolOpener(security, c.watched) });
  } catch (err) {
    return failure("security", err);
  }
}
