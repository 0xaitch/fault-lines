import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { allAlerts } from "@/lib/detect/run";
import { incidentProgress } from "@/lib/bd/logic";
import { allNudges, createLead, listLeads } from "@/lib/bd/service";
import { callbackUrl, webhookState } from "@/lib/bd/webhook";
import { isSample } from "@/lib/radar/service";

/** The pipeline: leads, what needs doing now, progress per incident, webhook status. Contact details inside, so token-protected. */
export async function GET(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  try {
    const [leads, nudges, alerts, webhook] = await Promise.all([listLeads(), allNudges(), allAlerts(), webhookState()]);
    const incidents = incidentProgress(leads);
    return Response.json({
      leads, nudges,
      incidents: Object.entries(incidents).map(([alertId, p]) => {
        const a = alerts.find((x) => x.id === alertId);
        return { alertId, dappName: a?.dappName ?? "Unknown", status: a?.status ?? null, createdAt: a?.createdAt ?? null, ...p };
      }),
      webhook: { ...webhook, callbackUrl: callbackUrl() },
      sample: isSample(),
    });
  } catch (err) {
    return failure("leads", err);
  }
}

const Body = z.object({
  kind: z.enum(["org", "protocol"]),
  name: z.string().trim().min(1).max(120),
  dappId: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  dappName: z.string().trim().min(1).max(120),
  wallets: z.array(z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/)).max(20).default([]),
  exposedUsd: z.number().min(0).max(1e13).default(0),
  message: z.string().max(4000).default(""),
  incident: z.boolean().default(false),
});

export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the lead's details" }, { status: 400 });
  try {
    return Response.json(await createLead(parsed.data));
  } catch (err) {
    return failure("leads", err);
  }
}
