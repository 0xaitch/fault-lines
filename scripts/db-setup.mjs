// Creates the tables in db/schema.sql, then (with --upload) copies a local .data/ store into the
// database, so a deployment starts with everything collected locally. Safe to re-run.
//   DATABASE_URL=postgres://... node scripts/db-setup.mjs [--upload]
import { readFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");
const sql = neon(url);
const root = process.cwd();

const schema = readFileSync(path.join(root, "db", "schema.sql"), "utf8").replace(/--.*$/gm, "");
for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await sql.query(stmt);
console.log("schema: ok");

if (process.argv.includes("--upload")) {
  const read = (f) => { try { return JSON.parse(readFileSync(path.join(root, ".data", f), "utf8")); } catch { return null; } };

  const watch = read("watchlist.json") ?? [];
  for (const w of watch) {
    await sql`insert into fault_lines_watchlist (id, org, address, kind, source, created_at)
      values (${w.id}::uuid, ${w.org}, ${w.address}, ${w.kind}, ${w.source}, ${w.createdAt}::timestamptz)
      on conflict (address) do nothing`;
  }
  console.log(`watchlist: ${watch.length}`);

  const cache = Object.entries(read("cache.json") ?? {});
  for (const [key, v] of cache) {
    await sql`insert into fault_lines_cache (key, data, fetched_at) values (${key}, ${JSON.stringify(v.data ?? null)}::jsonb, ${new Date(v.at).toISOString()}::timestamptz)
      on conflict (key) do update set data = excluded.data, fetched_at = excluded.fetched_at`;
  }
  console.log(`cache: ${cache.length}`);

  const docs = Object.entries(read("docs.json") ?? {});
  for (const [k, data] of docs) {
    const at = k.indexOf(":");
    await sql`insert into fault_lines_docs (kind, id, data) values (${k.slice(0, at)}, ${k.slice(at + 1)}, ${JSON.stringify(data)}::jsonb)
      on conflict (kind, id) do update set data = excluded.data, updated_at = now()`;
  }
  console.log(`docs: ${docs.length}`);
}
