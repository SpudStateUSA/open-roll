/** Server-only. Data-source keys come from Worker secrets; there is no built-in fallback. */
export type KeyName = "CONGRESS_API_KEY" | "FEC_API_KEY" | "OPENSTATES_API_KEY";

export function serverKey(name: KeyName): string | null {
  const env = (globalThis as { __env__?: Record<string, unknown> }).__env__ ?? process.env;
  const value = env[name];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
