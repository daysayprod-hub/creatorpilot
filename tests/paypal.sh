#!/usr/bin/env bash
# PayPal + YooKassa provider tests: second local dev server (port 8788) with PAYMENT_PROVIDER=paypal, mock PayPal API on :8798.
set -euo pipefail
cd "$(dirname "$0")/.."
P=.wrangler-test-pp; rm -rf $P
npx wrangler d1 migrations apply creatorpilot --local --persist-to $P >/dev/null
npx wrangler dev --local --persist-to $P --port 8788 --ip 127.0.0.1 --inspector-port 9239 \
  --var PAYMENT_PROVIDER:paypal --var PAYPAL_CLIENT_ID:cid --var PAYPAL_CLIENT_SECRET:csecret --var PAYPAL_WEBHOOK_ID:WH-TEST \
  --var PAYPAL_API_BASE:http://127.0.0.1:8798 --var APP_ORIGIN:http://127.0.0.1:8788 --var YOOKASSA_SHOP_ID:shop1 --var YOOKASSA_SECRET_KEY:secret1 --var YOOKASSA_API_BASE:http://127.0.0.1:8797 >/tmp/wrangler-pp.log 2>&1 &
DEV=$!; trap 'kill $DEV 2>/dev/null || true; pkill -f workerd 2>/dev/null || true; rm -rf $P' EXIT
for i in $(seq 1 60); do curl -sf http://127.0.0.1:8788/api/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:8788/api/health >/dev/null || { echo "dev server failed"; tail -30 /tmp/wrangler-pp.log; exit 1; }
PERSIST=$P node --test --test-concurrency=1 tests/paypal.test.mjs tests/yookassa.test.mjs
