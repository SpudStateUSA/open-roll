#!/bin/bash
# Same as ../wr22.sh but runs the cached Node 22 binary directly (npx node@22 hangs on registry checks). Token never echoed.
N=<box-home>/.npm/_npx/52027bd8fc0022aa/node_modules/node/bin/node
W=<box>/grok-builds/wrangler-cli/node_modules/wrangler/bin/wrangler.js
CLOUDFLARE_API_TOKEN="$CLOUDFLARE_WORKERS_TOKEN" CLOUDFLARE_ACCOUNT_ID=<cf-account> exec "$N" "$W" "$@"
