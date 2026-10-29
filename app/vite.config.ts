import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";

export default defineConfig(({ command, isPreview }) => ({
  server: { host: "0.0.0.0", port: 8080, strictPort: true },
  preview: { host: "127.0.0.1", port: 8081, strictPort: true },
  resolve: { tsconfigPaths: true },
  plugins: [
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: "cloudflare_module",
            compatibilityDate: "2026-10-01",
            cloudflare: {
              deployConfig: true,
              nodeCompat: true,
              wrangler: {
                name: "open-roll",
                workers_dev: true,
                observability: { enabled: true },
                vars: { VITE_PUBLIC_HOSTNAME: "open-roll.spud-fleet.workers.dev" },
                durable_objects: { bindings: [{ name: "RATE_LIMITER", class_name: "RateLimiter" }] },
                migrations: [{ tag: "v1", new_sqlite_classes: ["RateLimiter"] }],
              },
            },
            // Nitro v3 only registers server/middleware/* when serverDir is set.
            serverDir: "./server",
          }),
        ]
      : []),
    viteReact(),
  ],
}));
