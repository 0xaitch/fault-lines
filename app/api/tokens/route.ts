import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { addToken, removeToken, watchedTokens } from "@/lib/detect/run";
import type { WatchedToken } from "@/lib/detect/types";
import { isSample } from "@/lib/radar/service";
import { fungibleByAddress } from "@/lib/zerion/client";

const Add = z.object({
  dappId: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  dappName: z.string().trim().min(1).max(100),
  chain: z.string().regex(/^[a-z0-9-]{2,40}$/),
  address: z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/),
  mode: z.enum(["price", "peg-usd", "peg-eth"]),
  llamaId: z.string().max(40).nullable().default(null),
  source: z.enum(["manual", "DefiLlama"]).default("manual"),
});

export async function GET() {
  try {
    return Response.json({ tokens: await watchedTokens(), sample: isSample() });
  } catch (err) {
    return failure("tokens", err);
  }
}

/** Watch a token for an app. One Zerion lookup finds its fungible id (needed for price charts). */
export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  if (isSample()) return Response.json({ error: "Sample mode watches invented tokens. Add a Zerion key to watch real ones." }, { status: 400 });
  const parsed = Add.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the app, chain, address and mode" }, { status: 400 });
  const b = parsed.data;
  try {
    const f = await fungibleByAddress(b.chain, b.address);
    if (!f) return Response.json({ error: "Zerion doesn't know a token at that address on that chain" }, { status: 404 });
    const token: WatchedToken = {
      id: `${b.chain}:${b.address}`, dappId: b.dappId, dappName: b.dappName, chain: b.chain, address: b.address,
      fungibleId: f.id, symbol: f.symbol, mode: b.mode, llamaId: b.llamaId, source: b.source, addedAt: new Date().toISOString(),
    };
    await addToken(token);
    return Response.json({ token });
  } catch (err) {
    return failure("tokens", err);
  }
}

export async function DELETE(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[a-z0-9-]{2,40}:0x[0-9a-f]{40}$/.test(id)) return Response.json({ error: "Unknown token" }, { status: 400 });
  try {
    await removeToken(id);
    return Response.json({ ok: true });
  } catch (err) {
    return failure("tokens", err);
  }
}
