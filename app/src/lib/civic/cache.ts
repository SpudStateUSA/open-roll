import { CACHE_TTL_MS, type ApiResult } from "./model";

const PREFIX = "civic-ledger:cache:";

function isEmptyList(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const record = data as { results?: unknown; totals?: unknown; unavailable?: unknown };
  if (record.unavailable === true) return true;
  if (Array.isArray(record.results) && record.results.length === 0) return true;
  if ("totals" in record && record.totals == null) return true;
  return false;
}

export function readStale<T>(key: string): { at: number; data: T } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (!parsed || typeof parsed.at !== "number" || isEmptyList(parsed.data)) return null;
    return parsed;
  } catch {
    return null;
  }
}
export async function cached<T>(
  key: string,
  fresh: boolean,
  load: () => Promise<ApiResult<T>>,
): Promise<ApiResult<T>> {
  const storageKey = PREFIX + key;
  if (!fresh && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; data: T };
        if (isEmptyList(parsed?.data)) {
          localStorage.removeItem(storageKey);
        } else if (parsed && Date.now() - parsed.at < CACHE_TTL_MS) {
          return { ok: true, data: parsed.data, fetchedAt: parsed.at };
        }
      }
    } catch {
      /* ignore broken cache */
    }
  }
  const result = await load();
  if (result.ok && typeof window !== "undefined") {
    try {
      if (isEmptyList(result.data)) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify({ at: result.fetchedAt, data: result.data }));
    } catch {
      /* storage full */
    }
  }
  return result;
}
