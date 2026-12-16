/**
 * Storage for the watchlist, cached scans and small documents. Postgres (Neon) when DATABASE_URL is
 * set (tables in db/schema.sql), otherwise JSON files in .data/ (local development only: Vercel's disk
 * doesn't persist).
 */
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { WatchEntry, WatchKind } from "@/lib/radar/types";

let db: NeonQueryFunction<false, false> | null | undefined;
function pg(): NeonQueryFunction<false, false> | null {
  if (db !== undefined) return db;
  const url = process.env.DATABASE_URL;
  db = url ? neon(url) : null;
  return db;
}

export const storageKind = () => (pg() ? "postgres" : "local files");

const iso = (v: unknown) => new Date(v as string).toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

/* ---------------- local files ---------------- */

const DIR = path.join(process.cwd(), ".data");
async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, file), "utf8")) as T;
  } catch {
    return fallback;
  }
}
let writing = Promise.resolve();
function writeJson(file: string, data: unknown): Promise<void> {
  // serialise writes so concurrent requests can't interleave a file
  writing = writing.then(async () => {
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, file), JSON.stringify(data));
  });
  return writing;
}

/* ---------------- watchlist ---------------- */

interface Row { id: string; org: string; address: string; kind: WatchKind; source: string; created_at: string }
const fromRow = (r: Row): WatchEntry => ({ id: r.id, org: r.org, address: r.address, kind: r.kind, source: r.source, createdAt: iso(r.created_at) });

export async function listWatch(): Promise<WatchEntry[]> {
  const sql = pg();
  if (sql) {
    try {
      const rows = await sql`select id, org, address, kind, source, created_at from fault_lines_watchlist order by org limit 5000`;
      return (rows as Row[]).map(fromRow);
    } catch (err) {
      throw new Error(`watchlist read failed: ${(err as Error).message}`);
    }
  }
  return readJson<WatchEntry[]>("watchlist.json", []);
}

/** Adds entries, skipping addresses already watched. Returns how many were new. */
export async function addWatch(entries: Omit<WatchEntry, "id" | "createdAt">[]): Promise<number> {
  const existing = new Set((await listWatch()).map((e) => e.address));
  const fresh = entries.filter((e, i, all) => !existing.has(e.address) && all.findIndex((x) => x.address === e.address) === i);
  if (!fresh.length) return 0;
  const now = new Date().toISOString();
  const sql = pg();
  if (sql) {
    try {
      await sql`insert into fault_lines_watchlist (org, address, kind, source)
        select * from unnest(${fresh.map((e) => e.org)}::text[], ${fresh.map((e) => e.address)}::text[], ${fresh.map((e) => e.kind)}::text[], ${fresh.map((e) => e.source)}::text[])
        on conflict (address) do nothing`;
    } catch (err) {
      throw new Error(`watchlist write failed: ${(err as Error).message}`);
    }
  } else {
    const all = await readJson<WatchEntry[]>("watchlist.json", []);
    await writeJson("watchlist.json", [...all, ...fresh.map((e) => ({ ...e, id: randomUUID(), createdAt: now }))]);
  }
  return fresh.length;
}

export async function removeWatch(id: string): Promise<void> {
  const sql = pg();
  if (sql) {
    try {
      await sql`delete from fault_lines_watchlist where id = ${id}::uuid`;
    } catch (err) {
      throw new Error(`watchlist delete failed: ${(err as Error).message}`);
    }
    return;
  }
  const all = await readJson<WatchEntry[]>("watchlist.json", []);
  await writeJson("watchlist.json", all.filter((e) => e.id !== id));
}

/* ---------------- cache ---------------- */

type Cache = Record<string, { at: number; data: unknown }>;
let memo: Cache | null = null;
let memoMtime = 0;

/** The local cache file, reloaded when another route (or process) has written it since. */
async function localCache(): Promise<Cache> {
  let mtime = 0;
  try { mtime = (await fs.stat(path.join(DIR, "cache.json"))).mtimeMs; } catch { /* no file yet */ }
  if (!memo || mtime > memoMtime) {
    memo = await readJson<Cache>("cache.json", {});
    memoMtime = mtime;
  }
  return memo;
}

export async function cacheGet<T>(key: string, maxAgeMs: number): Promise<T | null> {
  const sql = pg();
  if (sql) {
    const rows = await sql`select data, fetched_at from fault_lines_cache where key = ${key}`;
    const r = rows[0];
    if (!r || Date.now() - Date.parse(iso(r.fetched_at)) > maxAgeMs) return null;
    return r.data as T;
  }
  const hit = (await localCache())[key];
  return hit && Date.now() - hit.at <= maxAgeMs ? (hit.data as T) : null;
}

/** Many keys at once (the map reads every wallet's snapshot). */
export async function cacheGetMany<T>(keys: string[], maxAgeMs: number): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  const sql = pg();
  if (sql) {
    if (!keys.length) return out;
    const since = new Date(Date.now() - maxAgeMs).toISOString();
    const rows = await sql`select key, data from fault_lines_cache where key = any(${keys}::text[]) and fetched_at >= ${since}::timestamptz`;
    for (const r of rows) out.set(r.key as string, r.data as T);
    return out;
  }
  const all = await localCache();
  for (const k of keys) {
    const hit = all[k];
    if (hit && Date.now() - hit.at <= maxAgeMs) out.set(k, hit.data as T);
  }
  return out;
}

export async function cacheSet(key: string, data: unknown): Promise<void> {
  const sql = pg();
  if (sql) {
    await sql`insert into fault_lines_cache (key, data, fetched_at) values (${key}, ${json(data)}::jsonb, now())
      on conflict (key) do update set data = excluded.data, fetched_at = excluded.fetched_at`;
    return;
  }
  const all = await localCache();
  all[key] = { at: Date.now(), data };
  await writeJson("cache.json", all);
  try { memoMtime = (await fs.stat(path.join(DIR, "cache.json"))).mtimeMs; } catch { /* ignore */ }
}

/* ---------------- documents (watched tokens, checks, alerts) ---------------- */

type Docs = Record<string, unknown>;
const docKey = (kind: string, id: string) => `${kind}:${id}`;

export async function docList<T>(kind: string): Promise<T[]> {
  const sql = pg();
  if (sql) {
    try {
      const rows = await sql`select data from fault_lines_docs where kind = ${kind} order by updated_at desc limit 2000`;
      return rows.map((r) => r.data as T);
    } catch (err) {
      throw new Error(`${kind} read failed: ${(err as Error).message}`);
    }
  }
  const all = await readJson<Docs>("docs.json", {});
  return Object.entries(all).filter(([k]) => k.startsWith(`${kind}:`)).map(([, v]) => v as T);
}

export async function docGet<T>(kind: string, id: string): Promise<T | null> {
  const sql = pg();
  if (sql) {
    const rows = await sql`select data from fault_lines_docs where kind = ${kind} and id = ${id}`;
    return (rows[0]?.data as T) ?? null;
  }
  return ((await readJson<Docs>("docs.json", {}))[docKey(kind, id)] as T) ?? null;
}

export async function docPut(kind: string, id: string, data: unknown): Promise<void> {
  const sql = pg();
  if (sql) {
    try {
      await sql`insert into fault_lines_docs (kind, id, data, updated_at) values (${kind}, ${id}, ${json(data)}::jsonb, now())
        on conflict (kind, id) do update set data = excluded.data, updated_at = excluded.updated_at`;
    } catch (err) {
      throw new Error(`${kind} write failed: ${(err as Error).message}`);
    }
    return;
  }
  // read-modify-write inside the write queue, so concurrent puts don't drop each other
  writing = writing.then(async () => {
    const all = await readJson<Docs>("docs.json", {});
    all[docKey(kind, id)] = data;
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, "docs.json"), JSON.stringify(all));
  });
  return writing;
}

export async function docDelete(kind: string, id: string): Promise<void> {
  const sql = pg();
  if (sql) {
    await sql`delete from fault_lines_docs where kind = ${kind} and id = ${id}`;
    return;
  }
  writing = writing.then(async () => {
    const all = await readJson<Docs>("docs.json", {});
    delete all[docKey(kind, id)];
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, "docs.json"), JSON.stringify(all));
  });
  return writing;
}
