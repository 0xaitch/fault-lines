/**
 * Storage for the watchlist and cached scans. Supabase when SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY are set (tables in supabase/migrations/0001_fault_lines.sql), otherwise JSON
 * files in .data/ (local development only: Vercel's disk doesn't persist).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { WatchEntry, WatchKind } from "@/lib/radar/types";

let db: SupabaseClient | null | undefined;
function supabase(): SupabaseClient | null {
  if (db !== undefined) return db;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  db = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return db;
}

export const storageKind = () => (supabase() ? "supabase" : "local files");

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
const fromRow = (r: Row): WatchEntry => ({ id: r.id, org: r.org, address: r.address, kind: r.kind, source: r.source, createdAt: r.created_at });

export async function listWatch(): Promise<WatchEntry[]> {
  const s = supabase();
  if (s) {
    const { data, error } = await s.from("fault_lines_watchlist").select("*").order("org").limit(5000);
    if (error) throw new Error(`watchlist read failed: ${error.message}`);
    return (data as Row[]).map(fromRow);
  }
  return readJson<WatchEntry[]>("watchlist.json", []);
}

/** Adds entries, skipping addresses already watched. Returns how many were new. */
export async function addWatch(entries: Omit<WatchEntry, "id" | "createdAt">[]): Promise<number> {
  const existing = new Set((await listWatch()).map((e) => e.address));
  const fresh = entries.filter((e, i, all) => !existing.has(e.address) && all.findIndex((x) => x.address === e.address) === i);
  if (!fresh.length) return 0;
  const now = new Date().toISOString();
  const s = supabase();
  if (s) {
    const { error } = await s.from("fault_lines_watchlist").insert(fresh.map((e) => ({ org: e.org, address: e.address, kind: e.kind, source: e.source })));
    if (error) throw new Error(`watchlist write failed: ${error.message}`);
  } else {
    const all = await readJson<WatchEntry[]>("watchlist.json", []);
    await writeJson("watchlist.json", [...all, ...fresh.map((e) => ({ ...e, id: randomUUID(), createdAt: now }))]);
  }
  return fresh.length;
}

export async function removeWatch(id: string): Promise<void> {
  const s = supabase();
  if (s) {
    const { error } = await s.from("fault_lines_watchlist").delete().eq("id", id);
    if (error) throw new Error(`watchlist delete failed: ${error.message}`);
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
  const s = supabase();
  if (s) {
    const { data } = await s.from("fault_lines_cache").select("data, fetched_at").eq("key", key).maybeSingle();
    if (!data || Date.now() - Date.parse(data.fetched_at) > maxAgeMs) return null;
    return data.data as T;
  }
  const hit = (await localCache())[key];
  return hit && Date.now() - hit.at <= maxAgeMs ? (hit.data as T) : null;
}

/** Many keys at once (the map reads every wallet's snapshot). */
export async function cacheGetMany<T>(keys: string[], maxAgeMs: number): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  const s = supabase();
  if (s) {
    for (let i = 0; i < keys.length; i += 200) {
      const { data } = await s.from("fault_lines_cache").select("key, data, fetched_at").in("key", keys.slice(i, i + 200));
      for (const r of data ?? []) if (Date.now() - Date.parse(r.fetched_at) <= maxAgeMs) out.set(r.key, r.data as T);
    }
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
  const s = supabase();
  if (s) {
    await s.from("fault_lines_cache").upsert({ key, data, fetched_at: new Date().toISOString() });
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
  const s = supabase();
  if (s) {
    const { data, error } = await s.from("fault_lines_docs").select("data").eq("kind", kind).order("updated_at", { ascending: false }).limit(2000);
    if (error) throw new Error(`${kind} read failed: ${error.message}`);
    return (data ?? []).map((r) => r.data as T);
  }
  const all = await readJson<Docs>("docs.json", {});
  return Object.entries(all).filter(([k]) => k.startsWith(`${kind}:`)).map(([, v]) => v as T);
}

export async function docGet<T>(kind: string, id: string): Promise<T | null> {
  const s = supabase();
  if (s) {
    const { data } = await s.from("fault_lines_docs").select("data").eq("kind", kind).eq("id", id).maybeSingle();
    return (data?.data as T) ?? null;
  }
  return ((await readJson<Docs>("docs.json", {}))[docKey(kind, id)] as T) ?? null;
}

export async function docPut(kind: string, id: string, data: unknown): Promise<void> {
  const s = supabase();
  if (s) {
    const { error } = await s.from("fault_lines_docs").upsert({ kind, id, data, updated_at: new Date().toISOString() });
    if (error) throw new Error(`${kind} write failed: ${error.message}`);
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
  const s = supabase();
  if (s) {
    await s.from("fault_lines_docs").delete().eq("kind", kind).eq("id", id);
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
