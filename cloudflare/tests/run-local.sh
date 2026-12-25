#!/bin/bash
# Runs both Workers under wrangler dev (local D1 and R2, nothing deployed) and checks every endpoint.
# Needs `npm ci` in cloudflare/wall and cloudflare/relay. Nothing reaches Cloudflare; the old Netlify Wall is asked
# only with wrong keys (to check that refusals are handled). Usage: bash cloudflare/tests/run-local.sh
set -euo pipefail
CF="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(cd "$CF/.." && pwd)"
export WRANGLER_SEND_METRICS=false
TMP="$(mktemp -d)"; KEY="$TMP/wall-feed.key"
cleanup() { kill $(jobs -p) 2>/dev/null || true; rm -rf "$TMP" "$CF/wall/.dev.vars" "$CF/wall/.wrangler/state" "$CF/relay/.wrangler/state"; }
trap cleanup EXIT

PUB="$(cd "$CF/wall" && WALL_KEYFILE="$KEY" node builder/keygen.mjs | sed -n 's/^FEED_PUBKEY=//p')"
printf 'FEED_PUBKEY=%s\nOIDC_ISSUER=https://issuer.test\nOIDC_JWKS=http://127.0.0.1:9998/jwks\n' "$PUB" > "$CF/wall/.dev.vars"
rm -rf "$CF/wall/.wrangler/state" "$CF/relay/.wrangler/state"
(cd "$CF/relay" && npx wrangler dev --port 8787 --inspector-port 9231 --ip 127.0.0.1 >"$TMP/relay.log" 2>&1) &
(cd "$CF/wall" && npx wrangler dev --port 8788 --inspector-port 9232 --ip 127.0.0.1 >"$TMP/wall.log" 2>&1) &
(cd "$ROOT/tools/wallfeed" && python3 -m http.server 9999 --bind 127.0.0.1 >/dev/null 2>&1) &
# Ready = the Worker itself answers (a static page can answer before the Worker code is loaded).
for url in http://127.0.0.1:8787/nope http://127.0.0.1:8788/api/nope http://127.0.0.1:9999/; do
  for i in $(seq 120); do [ "$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$url")" != "000" ] && continue 2; sleep 1; done
  echo "$url did not start"; cat "$TMP"/*.log; exit 1
done
node "$CF/tests/relay.test.mjs" http://127.0.0.1:8787
node "$CF/tests/relay-iptv.test.mjs"
WALL_KEYFILE="$KEY" node "$CF/tests/wall.test.mjs"
