import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { isSample, snapshot, watchlist } from "@/lib/radar/service";

const Body = z.object({
  offset: z.number().int().min(0).default(0),
  size: z.number().int().min(1).max(10).default(5),
  force: z.boolean().default(false),
  // rescan these watchlist wallets instead of a batch (e.g. scans that predate a new field); always forced
  addresses: z.array(z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/)).min(1).max(10).optional(),
});

/**
 * Scans one batch of watchlist wallets (portfolio + app positions, cached a day). The page calls it
 * batch by batch so each request stays short and progress is visible.
 */
export async function POST(req: Request) {
  const denied = isSample() ? null : needsToken(req); // sample scans spend no quota
  if (denied) return denied;
  const { offset, size, force, addresses } = Body.parse((await req.json().catch(() => ({}))) ?? {});
  try {
    const watch = await watchlist();
    const batch = addresses ? watch.filter((w) => addresses.includes(w.address.toLowerCase())) : watch.slice(offset, offset + size);
    const errors: { address: string; error: string }[] = [];
    let quotaGone: unknown = null;
    await Promise.all(batch.map(async (w) => {
      try {
        await snapshot(w.address, force || !!addresses);
      } catch (err) {
        if ((err as { daily?: boolean }).daily) quotaGone = err;
        console.error("[scan]", w.address, err);
        errors.push({ address: w.address, error: (err as Error).message.slice(0, 160) });
      }
    }));
    // the daily quota is gone: stop the page's loop instead of failing every remaining wallet
    if (quotaGone) return failure("scan", quotaGone);
    if (addresses) return Response.json({ scanned: batch.length - errors.length, errors, next: null, total: batch.length, sample: isSample() });
    const end = offset + batch.length;
    return Response.json({ scanned: batch.length - errors.length, errors, next: end < watch.length ? end : null, total: watch.length, sample: isSample() });
  } catch (err) {
    return failure("scan", err);
  }
}
