/**
 * Seed the watchlist from DefiLlama's open-source treasury adapters
 * (github.com/DefiLlama/DefiLlama-Adapters, projects/treasury/*.js). Each adapter lists the wallets
 * a protocol's treasury lives in as `owners`, either inline or through a constant. Only EVM
 * addresses are taken; token lists (tokens, ownTokens) are ignored.
 */
const LIST = "https://api.github.com/repos/DefiLlama/DefiLlama-Adapters/contents/projects/treasury";
const ADDR = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;

/** Treasury wallet addresses named as `owners` in an adapter's source. Pure. */
export function ownersFromAdapter(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const consts = new Map<string, string[]>();
  for (const m of code.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(\[[^\]]*\]|["'`]0x[0-9a-fA-F]{40}["'`])/g)) {
    consts.set(m[1], [...m[2].matchAll(ADDR)].map((x) => x[0]));
  }
  const out = new Set<string>();
  for (const m of code.matchAll(/owners\s*:\s*(\[[^\]]*\]|[A-Za-z_]\w*)/g)) {
    const body = m[1];
    if (body.startsWith("[")) {
      for (const a of body.matchAll(ADDR)) out.add(a[0].toLowerCase());
      for (const id of body.matchAll(/(?<![\w.])([A-Za-z_]\w*)(?![\w(])/g)) consts.get(id[1])?.forEach((a) => out.add(a.toLowerCase()));
    } else {
      consts.get(body)?.forEach((a) => out.add(a.toLowerCase()));
    }
  }
  return [...out];
}

/** "badger-dao.js" → "Badger Dao" */
export const orgName = (file: string) =>
  file.replace(/\.js$/, "").split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

export interface ImportResult { files: number; orgs: { org: string; addresses: string[] }[]; next: number | null; total: number }

/** Reads `limit` adapter files starting at `offset`, at most `perOrg` wallets each. */
export async function importTreasuries(offset: number, limit: number, perOrg = 5): Promise<ImportResult> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "exposure-radar" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(LIST, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GitHub listing failed (${res.status})`);
  const files = ((await res.json()) as { name: string; type: string; download_url: string }[])
    .filter((f) => f.type === "file" && f.name.endsWith(".js") && f.download_url?.startsWith("https://raw.githubusercontent.com/DefiLlama/"))
    .sort((a, b) => a.name.localeCompare(b.name));
  const slice = files.slice(offset, offset + limit);
  const orgs = (await Promise.all(slice.map(async (f) => {
    try {
      const r = await fetch(f.download_url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return null;
      const addresses = ownersFromAdapter(await r.text()).slice(0, perOrg);
      return addresses.length ? { org: orgName(f.name), addresses } : null;
    } catch {
      return null;
    }
  }))).filter((x): x is NonNullable<typeof x> => !!x);
  const end = offset + slice.length;
  return { files: slice.length, orgs, next: end < files.length ? end : null, total: files.length };
}
