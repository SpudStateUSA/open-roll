import { DurableObject } from "cloudflare:workers";
import { countCall, type Window } from "./server/lib/rate-window.ts";

/** Per visitor: units per minute, where a unit is one upstream API request (minimum one per server call). */
export const CLIENT_LIMIT = 200;
export const CLIENT_PERIOD_MS = 60_000;
/** The whole app: upstream units per hour, so no burst can spend the shared data.gov / FEC hourly quotas. */
export const GLOBAL_LIMIT = 3000;
export const GLOBAL_PERIOD_MS = 60 * 60_000;
export const GLOBAL_NAME = "global-upstream-budget";

/**
 * One instance per client (idFromName(clientKey(ip))) plus one named GLOBAL_NAME for the app-wide budget.
 * SQLite-backed so it runs on the Workers free plan.
 */
export class RateLimiter extends DurableObject {
  /** Check-and-count: is there room for one more call? */
  take(scope: "client" | "global" = "client"): boolean {
    return this.add(1, scope);
  }

  /** Charge the extra upstream units a finished call used (beyond the one `take` counted). */
  charge(units: number, scope: "client" | "global" = "client"): boolean {
    if (!Number.isFinite(units) || units <= 0) return true;
    return this.add(Math.min(Math.ceil(units), 1000), scope);
  }

  private add(cost: number, scope: "client" | "global"): boolean {
    const [limit, period] = scope === "global" ? [GLOBAL_LIMIT, GLOBAL_PERIOD_MS] : [CLIENT_LIMIT, CLIENT_PERIOD_MS];
    const { window, allowed } = countCall(this.ctx.storage.kv.get<Window>("w"), Date.now(), limit, period, cost);
    this.ctx.storage.kv.put("w", window);
    return allowed;
  }
}
