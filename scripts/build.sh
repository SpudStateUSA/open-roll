#!/bin/bash
# Build Open Roll for Workers. usage: build.sh [hostname]   (defaults to the live hostname)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/app"
rm -rf .output node_modules/.nitro
VITE_PUBLIC_HOSTNAME=${1:-open-roll.spud-fleet.workers.dev} node scripts/with-app-env.mjs node_modules/.bin/vite build > /tmp/or-build.log 2>&1 || { tail -30 /tmp/or-build.log; exit 1; }
cp -n node_modules/.nitro/vite/services/ssr/assets/*.css .output/public/assets/
cd .output/public/assets
for f in *.js *.css; do printf "%s %s %s\n" "$f" "$(stat -c%s $f)" "$(gzip -9c $f | wc -c)"; done | sort -k2 -n -r > /tmp/bundle-now.txt
awk '{a+=$2;b+=$3} END {print "TOTAL js+css raw",a,"gzip",b}' /tmp/bundle-now.txt