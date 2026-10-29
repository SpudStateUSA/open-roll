import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Counts the upstream API requests (Congress.gov, openFEC, OpenStates) one server-function call makes,
 * so the rate limit can charge a visitor by upstream cost instead of one unit per call.
 * Kept on globalThis so the Nitro middleware and the app's server bundle share one instance.
 */
export type Meter = { calls: number };

const KEY = Symbol.for("open-roll.upstream-meter");
const holder = globalThis as unknown as Record<symbol, AsyncLocalStorage<Meter> | undefined>;
export const upstreamMeter: AsyncLocalStorage<Meter> = (holder[KEY] ??= new AsyncLocalStorage<Meter>());

/** Record one upstream request against the current server-function call (no-op outside one). */
export function countUpstream(): void {
  const meter = upstreamMeter.getStore();
  if (meter) meter.calls += 1;
}

/** Units to charge for a call: at least 1, otherwise one per upstream request it made. */
export function costOf(meter: Meter): number {
  return Math.max(1, meter.calls);
}
