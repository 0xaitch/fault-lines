/**
 * Route protection. Routes that spend Zerion quota in bulk or change the watchlist need the
 * FAULT_LINES_TOKEN (sent as x-fault-lines-token); in production they refuse to run without one configured.
 * Read routes that still call Zerion (wallet view, approval checks) are rate limited per IP.
 */
import { timingSafeEqual } from "node:crypto";

export const ADDRESS = /^0x[0-9a-f]{40}$/;
export const normAddress = (s: string) => s.trim().toLowerCase();

export function needsToken(req: Request): Response | null {
  const want = process.env.FAULT_LINES_TOKEN;
  if (!want) {
    return process.env.NODE_ENV === "production"
      ? Response.json({ error: "FAULT_LINES_TOKEN is not configured on the server" }, { status: 503 })
      : null; // local development: open
  }
  const got = req.headers.get("x-fault-lines-token") ?? "";
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (a.length === b.length && timingSafeEqual(a, b)) return null;
  const error = got
    ? "Locked: the access token saved in this browser is wrong. Update it in Access token on the Watchlist page."
    : "Locked: this needs the access token. Save it once in Access token on the Watchlist page.";
  return Response.json({ error }, { status: 401 });
}

const hits = new Map<string, { n: number; reset: number }>();
/** Fixed-window limit per IP and route, per server instance. */
export function limited(req: Request, route: string, max: number, windowMs = 60_000): Response | null {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const key = `${route}:${ip}`;
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + windowMs });
    return null;
  }
  h.n += 1;
  return h.n > max ? Response.json({ error: "Too many requests; wait a minute" }, { status: 429 }) : null;
}

/** Errors to the client stay generic; details go to the server log. */
export function failure(where: string, err: unknown): Response {
  console.error(`[${where}]`, err);
  const status = (err as { status?: number })?.status;
  // a used-up daily quota says when it resets; that message is safe to show as is
  if ((err as { daily?: boolean })?.daily) return Response.json({ error: (err as Error).message }, { status: 429 });
  const msg = status === 429 ? "Zerion rate limit reached; try again in a minute"
    : status === 400 ? "Zerion can't read this address (it may be a token contract or router)"
    : status === 401 ? "Zerion rejected the API key"
    : "Something went wrong; check the server log";
  return Response.json({ error: msg }, { status: status && status >= 400 && status < 500 ? status : 502 });
}
