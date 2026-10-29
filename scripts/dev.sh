#!/bin/bash
# Local dev server for Open Roll QA on :8080. Uses the fleet data.gov key (Congress.gov + OpenFEC) from the env file; never echoed.
cd <box>/grok-builds/open-roll/src
K=$(grep '^DATA_GOV_API_KEY=' <box-home>/.config/api-keys/keys.env | cut -d= -f2- | tr -d '"')
CONGRESS_API_KEY="$K" FEC_API_KEY="$K" exec npx -y node@22 scripts/with-app-env.mjs node_modules/.bin/vite dev --host 0.0.0.0 --port 8080
