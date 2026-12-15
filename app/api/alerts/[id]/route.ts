import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { setAlertStatus } from "@/lib/detect/run";
import { isSample } from "@/lib/radar/service";

const Body = z.object({ status: z.enum(["dismissed", "suspected"]) });

/** Dismiss an alert (false alarm), or reopen one. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/alerts/[id]">) {
  const denied = isSample() ? null : needsToken(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!/^[0-9a-f-]{36}$/.test(id) || !parsed.success) return Response.json({ error: "Unknown alert or status" }, { status: 400 });
  try {
    const alert = await setAlertStatus(id, parsed.data.status);
    return alert ? Response.json({ alert }) : Response.json({ error: "Alert not found" }, { status: 404 });
  } catch (err) {
    return failure("alerts", err);
  }
}
