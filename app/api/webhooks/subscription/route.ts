import { failure, needsToken } from "@/lib/guard";
import { listLeads } from "@/lib/bd/service";
import { callbackUrl, pickWallets, syncSubscription, webhookState } from "@/lib/bd/webhook";
import { isSample } from "@/lib/radar/service";

export async function GET(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  try {
    return Response.json({ ...(await webhookState()), callbackUrl: callbackUrl(), wouldWatch: pickWallets(await listLeads()) });
  } catch (err) {
    return failure("webhook", err);
  }
}

/** Points Zerion's webhook at the wallets of the warmest leads (re-created each time; free plan: 5 wallets, 7 days). */
export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  if (isSample()) return Response.json({ error: "Webhooks need a Zerion key." }, { status: 400 });
  try {
    return Response.json(await syncSubscription(await listLeads()));
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 400 && !(err as { daily?: boolean }).daily && (err as Error).message.startsWith("Set PUBLIC_URL")) {
      return Response.json({ error: (err as Error).message }, { status: 400 });
    }
    return failure("webhook", err);
  }
}
