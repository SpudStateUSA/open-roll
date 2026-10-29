/**
 * Every server function spends the app's Congress.gov, FEC and OpenStates quota, so each call is charged
 * by upstream cost (one unit per upstream request it makes, at least one) against two RateLimiter Durable
 * Objects (exports.cloudflare.ts): one per visitor (by IP, IPv6 by /64) and one app-wide hourly budget.
 * The check happens before the call; the extra units are charged after it, so a visitor who has spent
 * their budget is refused on the next call.
 */
import { clientKey } from "../lib/rate-window.ts";
import { costOf, upstreamMeter, type Meter } from "../lib/upstream-meter.ts";

interface RateLimitEvent {
  url: URL;
  req: Request;
}

type Stub = { take(scope?: "client" | "global"): Promise<boolean>; charge(units: number, scope?: "client" | "global"): Promise<boolean> };
type Limiters = { idFromName(name: string): unknown; get(id: unknown): Stub };

const GLOBAL_NAME = "global-upstream-budget";

const json = (status: number, error: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

let warnedNoBinding = false;

export default async function rateLimit(event: RateLimitEvent, next: () => unknown | Promise<unknown>): Promise<unknown> {
  if (!event.url.pathname.startsWith("/_serverFn/")) return next();
  const env = (globalThis as { __env__?: { RATE_LIMITER?: Limiters } }).__env__;
  const limiters = env?.RATE_LIMITER;
  if (!limiters) {
    if (env) {
      // Deployed on Workers without the binding: refuse rather than spend quota unmetered.
      console.error("[rate-limit] RATE_LIMITER binding is missing; refusing server calls");
      return json(503, "Lookups are temporarily unavailable.");
    }
    if (!warnedNoBinding) {
      warnedNoBinding = true;
      console.warn("[rate-limit] no RATE_LIMITER binding (local dev); server calls are not rate limited");
    }
    return next();
  }
  const client = limiters.get(limiters.idFromName(clientKey(event.req.headers.get("cf-connecting-ip") ?? "local")));
  const global = limiters.get(limiters.idFromName(GLOBAL_NAME));
  const [clientOk, globalOk] = await Promise.all([client.take("client"), global.take("global")]);
  if (!clientOk) return json(429, "Too many lookups. Wait a minute and try again.", { "retry-after": "60" });
  if (!globalOk) return json(429, "Open Roll has hit its hourly data budget. Try again later.", { "retry-after": "600" });
  const meter: Meter = { calls: 0 };
  try {
    return await upstreamMeter.run(meter, next);
  } finally {
    const extra = costOf(meter) - 1;
    if (extra >= 4) console.log(`[rate-limit] costly call path=${event.url.pathname.slice(0, 40)} units=${extra + 1}`);
    if (extra > 0) await Promise.all([client.charge(extra, "client"), global.charge(extra, "global")]).catch(() => {});
  }
}
