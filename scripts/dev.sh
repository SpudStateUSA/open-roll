#!/bin/bash
# Local dev server on :8080. Set CONGRESS_API_KEY, FEC_API_KEY, and OPENSTATES_API_KEY in the environment.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/app"
exec npm run dev