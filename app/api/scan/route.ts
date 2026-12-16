import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { cachedSnapshots, isSample, snapshot, watchlist } from "@/lib/radar/service";

const Body = z.object({
  offset: z.number().int().min(0).default(0),
  size: z.number().int().min(1).max(10).default(5),
  force: z.boolean().default(false),
  // rescan these watchlist wallets instead of a batch (e.g. scans that predate a new field); always forced
  addresses: z.array(z.string().trim().toLowerCase().regex(/^0x[0-9a-f]{40}$/)).min(1).max(10).optional(),
  // for a scheduler: scan up to `size` wallets that have no scan from the last day, then stop
  stale: z.boolean().default(false),
});

/**
 * Scans one batch of watchlist wallets (portfolio + app positions, cached a day). The page calls it
 * batch by batch so each request stays short and progress is visible. With `stale`, a scheduler calls
 * it every few minutes and each call picks up the next wallets whose scan is missing or over a day old.
 */
export async function POST(req: Request) {
  const denied = isSample() ? null : needsToken(req); // sample scans spend no quota
  if (denied) return denied;
  const { offset, size, force, addresses, stale } = Body.parse((await req.json().catch(() => ({}))) ?? {});
  try {
    const watch = await watchlist();
    const due = stale ? await dueWallets(watch) : [];
    const batch = stale ? due.slice(0, size) : addresses ? watch.filter((w) => addresses.includes(w.address.toLowerCase())) : watch.slice(offset, offset + size);
    const errors: { address: string; error: string }[] = [];
    let quotaGone: unknown = null;
    await Promise.all(batch.map(async (w) => {
      try {
        await snapshot(w.address, force || !!addresses || stale);
      } catch (err) {
        if ((err as { daily?: boolean }).daily) quotaGone = err;
        console.error("[scan]", w.address, err);
        errors.push({ address: w.address, error: (err as Error).message.slice(0, 160) });
      }
    }));
    // the daily quota is gone: stop the page's loop instead of failing every remaining wallet
    if (quotaGone) return failure("scan", quotaGone);
    if (stale) return Response.json({ scanned: batch.length - errors.length, errors, remaining: due.length - batch.length, total: watch.length, sample: isSample() });
    if (addresses) return Response.json({ scanned: batch.length - errors.length, errors, next: null, total: batch.length, sample: isSample() });
    const end = offset + batch.length;
    return Response.json({ scanned: batch.length - errors.length, errors, next: end < watch.length ? end : null, total: watch.length, sample: isSample() });
  } catch (err) {
    return failure("scan", err);
  }
}

/** Watchlist wallets with no scan from the last day, in watchlist order. */
async function dueWallets(watch: Awaited<ReturnType<typeof watchlist>>) {
  const fresh = await cachedSnapshots(watch);
  return watch.filter((w) => !fresh.has(w.address));
}
