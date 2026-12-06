#!/usr/bin/env bash
# Phase 17 follow-up: the launch-evening scenario on the beta plan.
#   - 2,000 students in one campus, every student's first deck pre-built (as onboarding does)
#   - API (ROLE=serve) pinned to 1 CPU; the worker (ROLE=worker) pinned to another CPU
#   - Postgres 0.5 CPU / 1 GB; Redis as in load/compose.yml; k6 pinned to a third CPU
#   - 20 swipes a second all run; at 1/4 of the run 100 students open their pre-built decks within
#     2 seconds (and swipe the first card); at 1/2, 100 students swipe in the same second
#   - flags as at launch: ranking on, learning and cf off (the defaults)
# Also reports Postgres transactions per `GET /v1/deck` call (no worker running while measured).
#   load/run-launch.sh <duration_s> <label>      results: load/out/launch-<label>*
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
DURATION_S="${1:-120}"; LABEL="${2:-run}"
OUT=load/out; mkdir -p "$OUT"
[ -f load/load.env ] || { echo "run load/run.sh once first (it writes load/load.env)"; exit 1; }
envval() { grep -m1 "^$1=" load/load.env | cut -d= -f2-; }
PW="$(envval LOAD_DB_PASSWORD)"
DB="postgres://vouch:${PW}@127.0.0.1:55432/vouch"
compose() { docker compose -f load/compose.yml --env-file load/load.env "$@"; }
psql_() { compose exec -T postgres psql -U vouch -d vouch -At "$@"; }
export LOAD_PG_CPUS="${LOAD_PG_CPUS:-0.5}" LOAD_PG_MEM="${LOAD_PG_MEM:-1G}" LOAD_PG_SHARED_BUFFERS="${LOAD_PG_SHARED_BUFFERS:-128MB}" LOAD_PG_CACHE="${LOAD_PG_CACHE:-512MB}"
compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --wait postgres redis
set -a; . <(grep -vE '^(JWT_SIGNING_KEYS|NODE_OPTIONS)=' load/load.env); set +a
export JWT_SIGNING_KEYS="$(envval JWT_SIGNING_KEYS)" JWT_ACTIVE_KID="$(envval JWT_ACTIVE_KID)"
export DATABASE_URL="$DB" REDIS_URL=redis://127.0.0.1:56379 PORT=53000 METRICS_PORT=59464 HOST=127.0.0.1
export RECS_TRACKING_ENABLED=true
for try in 1 2 3 4 5; do (cd apps/api && node migrations/run.js up) && break; sleep 3; done
node apps/api/scripts/load-prepare.js --pairs 0 --hours 3
(cd apps/api && ROLE=serve exec taskset -c 0 node src/main.js > "../../$OUT/launch-api-$LABEL.log" 2>&1) & API=$!
(cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec taskset -c 1 node src/main.js > "../../$OUT/launch-worker-$LABEL.log" 2>&1) & WORKER=$!
trap 'kill $API ${WORKER:-} 2>/dev/null || true; compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
until curl -fsS http://127.0.0.1:53000/ready >/dev/null 2>&1; do sleep 0.5; done
WARM_LIMIT=2000 WARM_TIMEOUT_S=900 node apps/api/scripts/load-warm.js
sleep 5
# Transactions per deck call, with the worker stopped so nothing else touches the database.
kill $WORKER 2>/dev/null || true; wait $WORKER 2>/dev/null || true
BASE_URL=http://127.0.0.1:53000 node apps/api/scripts/load-deck-txn.js 100 | tee "$OUT/launch-$LABEL.txt"
(cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec taskset -c 1 node src/main.js >> "../../$OUT/launch-worker-$LABEL.log" 2>&1) & WORKER=$!
sleep 8
psql_ -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements" >/dev/null; psql_ -c "SELECT pg_stat_statements_reset()" >/dev/null
lag() { while true; do psql_ -F, -c "SELECT now(), (SELECT count(*) FROM platform.outbox WHERE published_at IS NULL),
 coalesce((SELECT extract(epoch FROM now()-min(created_at)) FROM platform.outbox WHERE published_at IS NULL),0)::int" >> "$OUT/launch-$LABEL-lag.csv" 2>/dev/null || true
    sleep 3; done; }
rm -f "$OUT/launch-$LABEL-lag.csv" "$OUT/launch-$LABEL-cpu.csv"
python3 load/sample-cpu.py "$OUT/launch-$LABEL-cpu.csv" $API $WORKER "$(docker inspect --format '{{.Id}}' vouch-load-postgres-1)" & CPU=$!
lag & LAG=$!
docker run --rm --network host --cpuset-cpus 2 -v "$PWD/load:/load:ro" -v "$PWD/$OUT:/out" -w /load/k6 \
  -u "$(id -u):$(id -g)" -e BASE_URL=http://127.0.0.1:53000 -e DURATION_S="$DURATION_S" -e MODE="launch-$LABEL" \
  -e LAUNCH=1 -e SWIPERS=2000 \
  grafana/k6:1.3.0 run --quiet --summary-export "/out/launch-$LABEL-summary.json" recs-20k.js | tail -30 || true
sleep 10; kill $LAG $CPU 2>/dev/null || true
{
  echo "-- worker"; curl -fsS http://127.0.0.1:59465/metrics | grep -E '^(vouch_deck_build_seconds_(sum|count)|vouch_consumer_deferral_(max_seconds|seconds_(sum|count))|vouch_dead_letter_jobs\{queue="(fast|bulk)")' || true
  echo "-- top queries by total time (calls, total ms, mean ms, query)"
  psql_ -F' | ' -c "SELECT calls, round(total_exec_time::numeric), round(mean_exec_time::numeric,2), left(regexp_replace(query, '\\s+', ' ', 'g'), 110) FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 14"
  psql_ -c "SELECT 'unpublished outbox', count(*) FROM platform.outbox WHERE published_at IS NULL"
} >> "$OUT/launch-$LABEL.txt"
cat "$OUT/launch-$LABEL.txt"
