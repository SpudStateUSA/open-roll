#!/bin/bash
# Run lint, typecheck, test, and build for the app. Exits on first failure.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/app"
npm ci
npm run lint
npm run typecheck
npm test
npm run build