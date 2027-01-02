#!/usr/bin/env bash
# What a Forge build of this project runs on Devon's own machines (README, "Checked on each push").
# Only what a bare checkout can check: the save format and the bucket's bookkeeping. Nothing is
# built from the game, nothing is deployed and nothing can reach Cloudflare (tools/bucket_test.mjs).
# The browser tests (`node site.mjs test`) need both web builds and the game's files: run them by hand.
set -euo pipefail
cd "$(dirname "$0")/.."

# wrangler's local runtime keeps its state under the home folder; not in the machine's own
if [ -n "${FORGE_CACHE:-}" ]; then export npm_config_cache="$FORGE_CACHE/npm"; fi
export WRANGLER_SEND_METRICS=false

command -v python3 >/dev/null || { echo "ci: python3 is needed (tools/saves_test.mjs)"; exit 1; }
npm ci
node site.mjs test saves
node site.mjs test bucket
