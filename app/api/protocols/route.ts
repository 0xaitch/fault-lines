import { failure } from "@/lib/guard";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { describeControl, controlRisk, protocolOpener } from "@/lib/security/grade";
import { allSecurity } from "@/lib/security/service";

/**
 * Protocol leads: checked apps, ranked by risk weighted by how much watched money depends on them.
 * A risky protocol holding a lot of other teams' money is the best reason to reach out to it.
 */
export async function GET() {
  try {
    const watch = await watchlist();
    const rows = new Map(buildMap(watch, await cachedSnapshots(watch)).map((r) => [r.dappId, r]));
    const leads = (await allSecurity()).map((s) => {
      const row = rows.get(s.dappId);
      const watched = { valueUsd: row?.valueUsd ?? 0, orgs: row?.orgs ?? 0 };
      const worst = [...s.contracts].sort((a, b) => controlRisk(b.control) - controlRisk(a.control))[0];
      // log-weighted money so a $100M app doesn't drown every finding elsewhere; a track-record-only score counts for less
      const partial = s.partial ?? !worst;
      const priority = s.risk === null ? 0 : Math.round(s.risk * Math.max(0.2, Math.min(1, Math.log10(Math.max(watched.valueUsd, 1) / 1e4) / 3)) * (partial ? 0.6 : 1));
      return {
        dappId: s.dappId, dappName: s.dappName, risk: s.risk, label: s.label, partial, priority, watched, checkedAt: s.checkedAt,
        headline: worst ? `${worst.name ?? "Main contract"}: ${describeControl(worst.control)}` : "No contracts read yet: risk from track record only",
        audits: s.llama?.audits ?? null, hacks: s.hacks.length, contracts: s.contracts.length,
        opener: protocolOpener(s, watched),
      };
    })
      // a lead is about money on the watchlist: a checked app none of it sits in (or an alias Zerion keeps
      // under a second id, like aave-v3 next to aave-pool-v3) is left out
      .filter((l) => l.watched.valueUsd > 0)
      .sort((a, b) => b.priority - a.priority);
    return Response.json({ leads, sample: isSample() });
  } catch (err) {
    return failure("protocols", err);
  }
}
