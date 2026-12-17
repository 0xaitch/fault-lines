/**
 * One detection run:
 *  1. price check: DefiLlama's 5-minute prices for ETH and every watched token (free, one request),
 *     Zerion's day chart only for tokens DefiLlama doesn't price → assess() → save the check
 *  2. a "suspected" check opens an alert (one per token per day)
 *  3. DefiLlama's hack list confirms open alerts; alerts unconfirmed after 72h are marked so
 *  4. recent hacks of apps on the exposure map open confirmed alerts directly
 * Cost: no Zerion requests for tokens DefiLlama prices; the rest cost one each (plus ETH), at most
 * once per ZERION_FALLBACK_MINUTES. Runs closer together than DETECT_INTERVAL_MINUTES are skipped
 * unless forced, so a scheduler can call as often as it likes.
 */
import { randomUUID } from "node:crypto";
import { docDelete, docGet, docList, docPut } from "@/lib/store";
import { buildMap } from "@/lib/radar/exposure";
import { cachedSnapshots, isSample, watchlist } from "@/lib/radar/service";
import * as zerion from "@/lib/zerion/client";
import { assess, spark } from "./assess";
import { matchHack } from "./confirm";
import { llamaHacks } from "./llama";
import * as prices from "./prices";
import { ETH_COIN, fresh, llamaCharts, llamaCoin } from "./prices";
import { sampleChart, sampleTokens } from "./sample";
import type { Alert, ChartPoint, Check, WatchedToken } from "./types";

const DAY = 86400_000;
export const intervalMinutes = () => Math.max(1, Number(process.env.DETECT_INTERVAL_MINUTES) || 5);
/** Tokens DefiLlama doesn't price are checked on Zerion at most this often, to spare the allowance. */
export const fallbackMinutes = () => Math.max(15, Number(process.env.ZERION_FALLBACK_MINUTES) || 60);

export async function watchedTokens(): Promise<WatchedToken[]> {
  const list = await docList<WatchedToken>("token");
  return list.length || !isSample() ? list : sampleTokens();
}
export const addToken = (t: WatchedToken) => docPut("token", t.id, t);
export const removeToken = (id: string) => Promise.all([docDelete("token", id), docDelete("check", id)]);

export const latestChecks = () => docList<Check>("check");
export const allAlerts = async () => (await docList<Alert>("alert")).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const lastRun = () => docGet<{ at: string; summary: RunSummary }>("meta", "last-run");

export async function setAlertStatus(id: string, status: Alert["status"]): Promise<Alert | null> {
  const a = await docGet<Alert>("alert", id);
  if (!a) return null;
  const next = { ...a, status, updatedAt: new Date().toISOString() };
  await docPut("alert", id, next);
  return next;
}

export interface RunSummary {
  skipped: boolean;
  reason?: string;
  checked: number;
  opened: number;
  confirmed: number;
  zerionCalls: number;
  errors: string[];
}

const chartOf = (id: string): Promise<ChartPoint[]> => (isSample() ? Promise.resolve(sampleChart(id)) : zerion.chart(id, "day"));

export async function runDetection(force = false): Promise<RunSummary> {
  const now = Date.now();
  const prev = await lastRun();
  if (!force && prev && now - Date.parse(prev.at) < (intervalMinutes() - 1) * 60_000) {
    return { skipped: true, reason: `Last check was under ${intervalMinutes()} minutes ago`, checked: 0, opened: 0, confirmed: 0, zerionCalls: 0, errors: [] };
  }
  const summary: RunSummary = { skipped: false, checked: 0, opened: 0, confirmed: 0, zerionCalls: 0, errors: [] };
  const tokens = await watchedTokens();
  const alerts = await allAlerts();

  // 1–2. price checks
  if (tokens.length) {
    const llama = isSample() ? new Map<string, ChartPoint[]>() : await llamaCharts([ETH_COIN, ...tokens.map((t) => llamaCoin(t.chain, t.address))]);
    if (prices.llamaError) summary.errors.push(prices.llamaError);
    else if (!isSample() && !fresh(llama.get(ETH_COIN))) summary.errors.push(`DefiLlama prices: no fresh data (${llama.size} coins returned)`);
    const prevChecks = new Map((await latestChecks()).map((c) => [c.tokenId, c]));
    let eth: ChartPoint[] | null = fresh(llama.get(ETH_COIN)) ? llama.get(ETH_COIN)! : null;
    const ethSeries = async (): Promise<ChartPoint[]> => {
      if (eth) return eth;
      try {
        eth = await chartOf("eth");
        summary.zerionCalls++;
      } catch (err) {
        summary.errors.push(`ETH price: ${(err as Error).message}`);
        eth = [];
      }
      return eth;
    };
    for (const t of tokens) {
      try {
        const fromLlama = llama.get(llamaCoin(t.chain, t.address));
        let pts: ChartPoint[];
        let priceSource: Check["priceSource"];
        if (fresh(fromLlama)) {
          pts = fromLlama;
          priceSource = "DefiLlama";
        } else {
          const prev = prevChecks.get(t.id);
          if (!isSample() && prev?.priceSource === "Zerion" && now - Date.parse(prev.at) < (fallbackMinutes() - 1) * 60_000) continue;
          pts = await chartOf(t.fungibleId);
          summary.zerionCalls++;
          priceSource = "Zerion";
        }
        const ethPts = await ethSeries();
        const a = assess(t.symbol, t.mode, pts, ethPts);
        const check: Check = { ...a, tokenId: t.id, dappId: t.dappId, symbol: t.symbol, at: new Date().toISOString(), spark: spark(pts), ethSpark: spark(ethPts), priceSource };
        await docPut("check", t.id, check);
        summary.checked++;
        const open = alerts.find((x) => x.tokenId === t.id && now - Date.parse(x.createdAt) < DAY);
        if (a.level === "suspected" && !open) {
          const alert: Alert = {
            id: randomUUID(), dappId: t.dappId, dappName: t.dappName, tokenId: t.id, symbol: t.symbol, status: "suspected",
            source: "price check", reason: a.reason, createdAt: check.at, updatedAt: check.at, spark: check.spark, ethSpark: check.ethSpark, confirmation: null,
          };
          await docPut("alert", alert.id, alert);
          alerts.unshift(alert);
          summary.opened++;
        }
      } catch (err) {
        summary.errors.push(`${t.symbol}: ${(err as Error).message}`);
        if ((err as { daily?: boolean }).daily) break; // no point trying the rest today
      }
    }
  }

  // 3. confirm open alerts against DefiLlama's hack list
  const hacks = await llamaHacks();
  const llamaIds = new Map(tokens.map((t) => [t.dappId, t.llamaId]));
  for (const a of alerts.filter((x) => x.status === "suspected")) {
    const hit = matchHack(hacks, { name: a.dappName, llamaId: llamaIds.get(a.dappId) }, Date.parse(a.createdAt));
    if (hit) {
      a.status = "confirmed";
      a.confirmation = { name: hit.name, date: new Date(hit.date * 1000).toISOString(), amountUsd: hit.amount ?? null, technique: hit.technique ?? null, source: "DefiLlama" };
      a.updatedAt = new Date().toISOString();
      await docPut("alert", a.id, a);
      summary.confirmed++;
    } else if (now - Date.parse(a.createdAt) > 3 * DAY) {
      a.status = "unconfirmed";
      a.updatedAt = new Date().toISOString();
      await docPut("alert", a.id, a);
    }
  }

  // 4. recent hacks of apps on the map, even without a price signal
  const watch = await watchlist();
  const rows = buildMap(watch, await cachedSnapshots(watch));
  for (const h of hacks.filter((x) => now - x.date * 1000 < 7 * DAY)) {
    const row = rows.find((r) => matchHack([h], { name: r.dappName, llamaId: llamaIds.get(r.dappId) }, h.date * 1000, 0.5));
    if (!row || alerts.some((x) => x.dappId === row.dappId && Math.abs(Date.parse(x.createdAt) - h.date * 1000) < 7 * DAY)) continue;
    const at = new Date().toISOString();
    const alert: Alert = {
      id: randomUUID(), dappId: row.dappId, dappName: row.dappName, tokenId: null, symbol: null, status: "confirmed", source: "DefiLlama hack list",
      reason: `${h.name} listed as hacked${h.amount ? ` for $${Math.round(h.amount).toLocaleString("en-US")}` : ""}`, createdAt: at, updatedAt: at, spark: [], ethSpark: [],
      confirmation: { name: h.name, date: new Date(h.date * 1000).toISOString(), amountUsd: h.amount ?? null, technique: h.technique ?? null, source: "DefiLlama" },
    };
    await docPut("alert", alert.id, alert);
    alerts.unshift(alert);
    summary.opened++;
  }

  await docPut("meta", "last-run", { at: new Date().toISOString(), summary });
  return summary;
}
