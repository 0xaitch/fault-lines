import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { allAlerts } from "@/lib/detect/run";
import { nudgesFor } from "@/lib/bd/logic";
import { act, deleteLead, getLead } from "@/lib/bd/service";
import { STAGES } from "@/lib/bd/types";

const ID = /^[0-9a-f-]{36}$/;

export async function GET(req: Request, ctx: RouteContext<"/api/leads/[id]">) {
  const denied = needsToken(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Unknown lead" }, { status: 400 });
  try {
    const lead = await getLead(id);
    if (!lead) return Response.json({ error: "Lead not found" }, { status: 404 });
    return Response.json({ lead, nudges: nudgesFor(lead, await allAlerts()) });
  } catch (err) {
    return failure("lead", err);
  }
}

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("stage"), stage: z.enum(STAGES) }),
  z.object({ action: z.literal("sent"), message: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("reply"), text: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("note"), text: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("edit"), contact: z.string().trim().max(200).optional(), message: z.string().max(4000).optional(), followUpAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/).nullable().optional() }),
  z.object({ action: z.literal("dismiss"), key: z.string().max(200) }),
]);

export async function PATCH(req: Request, ctx: RouteContext<"/api/leads/[id]">) {
  const denied = needsToken(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const parsed = Action.safeParse(await req.json().catch(() => null));
  if (!ID.test(id) || !parsed.success) return Response.json({ error: "Unknown lead or action" }, { status: 400 });
  try {
    const lead = await act(id, parsed.data);
    if (!lead) return Response.json({ error: "Lead not found" }, { status: 404 });
    return Response.json({ lead, nudges: nudgesFor(lead, await allAlerts()) });
  } catch (err) {
    return failure("lead", err);
  }
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/leads/[id]">) {
  const denied = needsToken(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!ID.test(id)) return Response.json({ error: "Unknown lead" }, { status: 400 });
  try {
    await deleteLead(id);
    return Response.json({ ok: true });
  } catch (err) {
    return failure("lead", err);
  }
}
