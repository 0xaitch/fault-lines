import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { importTreasuries } from "@/lib/import/defillama";
import { addWatch } from "@/lib/store";

const Body = z.object({ offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(40).default(20) });

/** Imports a batch of DefiLlama treasury adapters; the page calls it repeatedly while `next` is set. */
export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const { offset, limit } = Body.parse((await req.json().catch(() => ({}))) ?? {});
  try {
    const r = await importTreasuries(offset, limit);
    const added = await addWatch(r.orgs.flatMap((o) => o.addresses.map((address) => ({ org: o.org, address, kind: "treasury" as const, source: "DefiLlama treasury adapters" }))));
    return Response.json({ added, orgs: r.orgs.length, next: r.next, total: r.total });
  } catch (err) {
    return failure("watchlist.import", err);
  }
}
