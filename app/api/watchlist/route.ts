import { z } from "zod";
import { ADDRESS, failure, needsToken, normAddress } from "@/lib/guard";
import { isSample, watchlist } from "@/lib/radar/service";
import { addWatch, removeWatch, storageKind } from "@/lib/store";

export async function GET() {
  try {
    return Response.json({ entries: await watchlist(), sample: isSample(), storage: storageKind() });
  } catch (err) {
    return failure("watchlist.get", err);
  }
}

const Add = z.object({
  org: z.string().trim().min(1).max(80),
  kind: z.enum(["treasury", "user"]).default("treasury"),
  addresses: z.string().max(20_000),
});

export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const parsed = Add.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Give an organisation name and at least one address" }, { status: 400 });
  const addresses = [...new Set((parsed.data.addresses.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) ?? []).map(normAddress))].filter((a) => ADDRESS.test(a));
  if (!addresses.length) return Response.json({ error: "No EVM addresses (0x…) found in what you pasted" }, { status: 400 });
  try {
    const added = await addWatch(addresses.map((address) => ({ org: parsed.data.org, address, kind: parsed.data.kind, source: "manual" })));
    return Response.json({ added, skipped: addresses.length - added });
  } catch (err) {
    return failure("watchlist.post", err);
  }
}

export async function DELETE(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id || id.startsWith("sample-")) return Response.json({ error: "Nothing to delete" }, { status: 400 });
  try {
    await removeWatch(id);
    return Response.json({ ok: true });
  } catch (err) {
    return failure("watchlist.delete", err);
  }
}
