#!/usr/bin/env bash
# LP-357: start the built API (npx nx build api) on a LOCAL database with the per-request tracer.
#
#   scripts/perf/api.sh <database> <trace.ndjson> [port]
#
# The database must be on this machine (docker run -d --name lp-mongo-perf -p 27041:27017 mongo:7)
# and its name must start with lp-perf. Schedules are off, mail goes to the dev_mail collection,
# and every request is logged by request-timing.ts (SLOW_REQUEST_MS=0). Extra environment
# (LP_PERF_STACKS=0, LP_MONGO_PORT, NODE_OPTIONS) passes through.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="${1:?database name (lp-perf...)}"
trace="${2:?trace file}"
port="${3:-3341}"
case "$db" in lp-perf*) ;; *) echo "the database name must start with lp-perf" >&2; exit 2 ;; esac
mkdir -p tmp/perf-audit
[ -f tmp/perf-audit/jwt.txt ] || openssl rand -hex 32 > tmp/perf-audit/jwt.txt
export MONGODB_URI="mongodb://127.0.0.1:${LP_MONGO_PORT:-27041}/$db"
export JWT_SECRET="$(cat tmp/perf-audit/jwt.txt)"
export API_PORT="$port" SLOW_REQUEST_MS="${SLOW_REQUEST_MS:-0}" DISABLE_SCHEDULES="${DISABLE_SCHEDULES:-true}"
export MAIL_PROVIDER=dev WEB_BASE_URL="${WEB_BASE_URL:-http://localhost:4200}" TRUST_PROXY_HOPS=1
export LP_PERF_TRACE="$(cd "$(dirname "$trace")" 2>/dev/null && pwd || (mkdir -p "$(dirname "$trace")" && cd "$(dirname "$trace")" && pwd))/$(basename "$trace")"
exec node --enable-source-maps -r ./scripts/perf/trace-preload.cjs dist/apps/api/main.js
