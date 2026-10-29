/**
 * Baseline security headers on every Worker response (2026-10-29 blast-radius).
 * No script CSP (SSR hydration uses inline scripts); only directives that can't break rendering.
 * frame-ancestors deliberately omitted so grok.me previews can still embed the site.
 */
const HEADERS: Record<string, string> = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "content-security-policy": "object-src 'none'; base-uri 'self'",
};

export default async function securityHeaders(
  event: { req: { method: string } },
  next: () => unknown | Promise<unknown>,
): Promise<unknown> {
  // HEAD: wrapping the result made h3 answer 404 (proved 2026-10-29), so pass it through untouched.
  if ((event.req.method ?? "GET").toUpperCase() === "HEAD") return next();
  const result = await next();
  if (!(result instanceof Response)) return result;
  const out = new Response(result.body, result);
  for (const [k, v] of Object.entries(HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}
