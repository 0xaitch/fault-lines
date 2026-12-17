import type { ZTx } from "@/lib/bd/logic";
import { ingestWebhook } from "@/lib/bd/service";
import { rescanWatched } from "@/lib/radar/service";
import { freshTimestamp, noteDelivery, verifySignature, zerionCert } from "@/lib/bd/webhook";

/**
 * Zerion's transaction webhook. Authenticated by Zerion's signature only (no access token): the
 * raw body is checked against the certificate Zerion names, which must be on zerion.io.
 * 4xx answers aren't retried by Zerion, so a bad signature is refused with 401 and dropped.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 2_000_000) return Response.json({ error: "Too large" }, { status: 413 });
  const ts = req.headers.get("x-timestamp") ?? "";
  const sig = req.headers.get("x-signature") ?? "";
  const certUrl = req.headers.get("x-certificate-url") ?? "";
  if (!ts || !sig || !freshTimestamp(ts)) return Response.json({ error: "Missing or stale signature" }, { status: 401 });
  const pem = await zerionCert(certUrl);
  if (!pem) return Response.json({ error: "Certificate not from Zerion" }, { status: 401 });
  if (!verifySignature(raw, ts, sig, pem)) return Response.json({ error: "Bad signature" }, { status: 401 });

  try {
    const body = JSON.parse(raw) as { data?: { attributes?: { address?: string } }; included?: (ZTx & { type?: string })[] };
    const address = body.data?.attributes?.address?.toLowerCase() ?? "";
    const txs = (body.included ?? []).filter((x) => !x.type || x.type === "transactions");
    const valid = /^0x[0-9a-f]{40}$/.test(address);
    const added = valid ? await ingestWebhook(address, txs) : 0;
    const rescanned = valid ? await rescanWatched(address) : false;
    await noteDelivery();
    return Response.json({ ok: true, added, rescanned });
  } catch (err) {
    console.error("[webhook]", err);
    // a 5xx makes Zerion retry, which is what we want for our own failures
    return Response.json({ error: "Couldn't process the delivery" }, { status: 500 });
  }
}
