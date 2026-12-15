/**
 * Matching alerts and apps against DefiLlama's hack list. Pure, tested in assess.test.ts.
 * A DefiLlama protocol id match wins; otherwise names are compared after dropping versions and
 * filler words ("Aave V3" ~ "AAVE", "Hylo Protocol" ~ "Hylo").
 */
import type { Hack } from "./types";

const FILLER = new Set(["protocol", "finance", "fi", "labs", "dao", "exchange", "network", "app", "markets", "market", "the"]);

export function baseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w) && !/^v\d+$/.test(w))
    .join("");
}

const version = (name: string) => name.toLowerCase().match(/\bv(\d+)\b/)?.[1] ?? null;

/** "Aave V3" and "Aave V4" are different deployments; "Aave V3" and "Aave" may be the same. */
export function versionsClash(a: string, b: string): boolean {
  const va = version(a), vb = version(b);
  return !!va && !!vb && va !== vb;
}

/** A name reduced once for matching, so many comparisons don't repeat the regex work. */
export interface NameKey { base: string; version: string | null }
export const nameKey = (name: string): NameKey => ({ base: baseName(name), version: version(name) });

export function sameKey(a: NameKey, b: NameKey): boolean {
  if (a.version && b.version && a.version !== b.version) return false;
  const x = a.base, y = b.base;
  if (x.length < 3 || y.length < 3) return false;
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.startsWith(y) || y.startsWith(x)));
}

export function sameProtocol(a: string, b: string): boolean {
  return sameKey(nameKey(a), nameKey(b));
}

/** Hacks of this app within `days` around `aroundMs`. */
export function matchHack(hacks: Hack[], app: { name: string; llamaId?: string | null }, aroundMs: number, days = 3): Hack | null {
  const win = days * 86400_000;
  const near = hacks.filter((h) => Math.abs(h.date * 1000 - aroundMs) <= win);
  return (
    near.find((h) => app.llamaId && h.defillamaId && String(h.defillamaId) === String(app.llamaId)) ??
    near.find((h) => sameProtocol(h.name, app.name)) ??
    null
  );
}
