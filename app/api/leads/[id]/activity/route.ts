import { failure, needsToken } from "@/lib/guard";
import { allAlerts } from "@/lib/detect/run";
import { nudgesFor } from "@/lib/bd/logic";
import { checkActivity } from "@/lib/bd/service";

/** Reads the lead's wallets' transactions since first contact: one ordinary Zerion request per wallet (at most 5). */
export async function POST(req: Request, ctx: RouteContext<"/api/leads/[id]/activity">) {
  const denied = needsToken(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Unknown lead" }, { status: 400 });
  try {
    const r = await checkActivity(id);
    if (!r) return Response.json({ error: "Lead not found" }, { status: 404 });
    return Response.json({ ...r, nudges: nudgesFor(r.lead, await allAlerts()) });
  } catch (err) {
    return failure("activity", err);
  }
}
