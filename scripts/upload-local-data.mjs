// One-off: copy the local .data/ store (watchlist, cached scans, docs) into Supabase, so a deployment
// starts with everything collected locally. Safe to re-run: rows are upserted by their keys.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/upload-local-data.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const dir = path.join(process.cwd(), ".data");
const read = (f) => { try { return JSON.parse(readFileSync(path.join(dir, f), "utf8")); } catch { return null; } };

async function upsert(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 200), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  console.log(`${table}: ${rows.length} rows`);
}

const watch = read("watchlist.json") ?? [];
await upsert("fault_lines_watchlist", watch.map((w) => ({ id: w.id, org: w.org, address: w.address, kind: w.kind, source: w.source, created_at: w.createdAt })), "address");

const cache = read("cache.json") ?? {};
await upsert("fault_lines_cache", Object.entries(cache).map(([k, v]) => ({ key: k, data: v.data, fetched_at: new Date(v.at).toISOString() })), "key");

const docs = read("docs.json") ?? {};
await upsert("fault_lines_docs", Object.entries(docs).map(([k, data]) => {
  const at = k.indexOf(":");
  return { kind: k.slice(0, at), id: k.slice(at + 1), data };
}), "kind,id");
