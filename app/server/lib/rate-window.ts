export type Window = { start: number; count: number };

/** Fixed window: count `cost` units into `prev` (or a fresh window) and say whether the total fits under `limit`. */
export function countCall(
  prev: Window | undefined,
  now: number,
  limit: number,
  periodMs: number,
  cost = 1,
): { window: Window; allowed: boolean } {
  const window = prev && now - prev.start < periodMs ? { start: prev.start, count: prev.count + cost } : { start: now, count: cost };
  return { window, allowed: window.count <= limit };
}

/** Rate-limit key for a client IP. IPv6 hosts rotate addresses within their /64, so key on the /64. */
export function clientKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
