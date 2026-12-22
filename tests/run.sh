#!/usr/bin/env bash
# Runs the API test-suite against a local wrangler dev (local D1, mocked Gemini/Stripe).
set -euo pipefail
cd "$(dirname "$0")/.."
P=.wrangler-test
rm -rf $P
npx wrangler d1 migrations apply creatorpilot --local --persist-to $P >/dev/null
npx wrangler dev --local --persist-to $P --port 8787 --ip 127.0.0.1 >/tmp/wrangler-dev.log 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null || true; pkill -f workerd 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf http://127.0.0.1:8787/api/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:8787/api/health >/dev/null || { echo "dev server failed"; tail -30 /tmp/wrangler-dev.log; exit 1; }
PERSIST=$P node --test --test-concurrency=1 tests/api.test.mjs tests/push.test.mjs
