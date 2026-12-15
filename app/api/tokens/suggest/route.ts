import { failure } from "@/lib/guard";
import { suggestToken } from "@/lib/detect/llama";
import { watchedTokens } from "@/lib/detect/run";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";

/** Each top map app's own token, from DefiLlama's protocol listings (free; no Zerion calls). */
export async function GET() {
  if (isSample()) return Response.json({ suggestions: [] });
  try {
    const watch = await watchlist();
    const rows = buildMap(watch, await cachedSnapshots(watch)).slice(0, 25);
    const have = new Set((await watchedTokens()).map((t) => t.dappId));
    const found = await Promise.all(rows.filter((r) => !have.has(r.dappId)).map((r) => suggestToken(r.dappId, r.dappName)));
    return Response.json({ suggestions: found.filter(Boolean) });
  } catch (err) {
    return failure("suggest", err);
  }
}
