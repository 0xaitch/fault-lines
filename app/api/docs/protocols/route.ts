import { failure } from "@/lib/guard";
import { findProtocolIn, llamaProtocols } from "@/lib/detect/llama";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import { describeControl } from "@/lib/security/grade";
import { allSecurity } from "@/lib/security/service";

const httpUrl = (u: string | null | undefined) => (u && /^https:\/\//i.test(u) ? u : null);

/**
 * The protocol directory: every app on the map with its reference links from DefiLlama's listing
 * (website, X, GitHub, audits) and what our own security check found. No Zerion requests;
 * DefiLlama's protocol list is cached for 6 hours.
 */
export async function GET() {
  try {
    const watch = await watchlist();
    const rows = buildMap(watch, await cachedSnapshots(watch)).slice(0, 60);
    const llama = isSample() ? [] : await llamaProtocols().catch(() => []);
    const security = new Map((await allSecurity()).map((s) => [s.dappId, s]));
    const protocols = rows.map((r) => {
      const p = findProtocolIn(llama, r.dappName);
      const s = security.get(r.dappId);
      return {
        dappId: r.dappId, dappName: r.dappName, valueUsd: r.valueUsd, orgs: r.orgs, chains: r.chains,
        listing: p ? {
          name: p.name, category: p.category ?? null, description: p.description ?? null,
          website: httpUrl(p.url), x: p.twitter ? `https://x.com/${encodeURIComponent(p.twitter)}` : null,
          github: (p.github ?? []).slice(0, 2).map((g) => `https://github.com/${encodeURIComponent(g)}`),
          audits: (p.audit_links ?? []).map(httpUrl).filter((u): u is string => !!u).slice(0, 5),
          defillama: p.slug ? `https://defillama.com/protocol/${encodeURIComponent(p.slug)}` : null,
        } : null,
        security: s ? {
          label: s.label, risk: s.risk, partial: s.partial ?? s.contracts.length === 0, checkedAt: s.checkedAt, hacks: s.hacks.length,
          contracts: s.contracts.slice(0, 4).map((c) => ({ name: c.name, chain: c.chain, address: c.address, control: describeControl(c.control) })),
        } : null,
      };
    });
    return Response.json({ protocols, sample: isSample() });
  } catch (err) {
    return failure("docs", err);
  }
}
