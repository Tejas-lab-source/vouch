#!/usr/bin/env bash
# Phase 19: Gossip under a light load. ACTIVE students (default 500) read the Gossip tab and the club
# feed (with Gossip cards), react, run the composer's live check and post; the moderation check runs
# in the worker with the FAKE adapter (never used in production). API and worker run as host
# processes, Postgres and Redis as in load/compose.yml (same arrangement as load/run-radar.sh).
#   load/run-gossip.sh <duration_s> <active>
# Results: load/out/gossip-<active>.json (k6 summary), load/out/gossip-<active>.txt (the numbers in the report).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
DURATION_S="${1:-120}"; ACTIVE="${2:-500}"
OUT=load/out; mkdir -p "$OUT"
[ -f load/load.env ] || { echo "run load/run.sh once first (it writes load/load.env)"; exit 1; }
envval() { grep -m1 "^$1=" load/load.env | cut -d= -f2-; }
PW="$(envval LOAD_DB_PASSWORD)"
DB="postgres://vouch:${PW}@127.0.0.1:55432/vouch"
compose() { docker compose -f load/compose.yml --env-file load/load.env "$@"; }
psql_() { compose exec -T postgres psql -U vouch -d vouch -At "$@"; }
export LOAD_PG_CPUS="${LOAD_PG_CPUS:-1}" LOAD_PG_MEM="${LOAD_PG_MEM:-1G}" LOAD_PG_SHARED_BUFFERS="${LOAD_PG_SHARED_BUFFERS:-128MB}" LOAD_PG_CACHE="${LOAD_PG_CACHE:-512MB}"
compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --wait postgres redis
set -a; . <(grep -vE '^(JWT_SIGNING_KEYS|NODE_OPTIONS)=' load/load.env); set +a
export JWT_SIGNING_KEYS="$(envval JWT_SIGNING_KEYS)" JWT_ACTIVE_KID="$(envval JWT_ACTIVE_KID)"
export DATABASE_URL="$DB" REDIS_URL=redis://127.0.0.1:56379 PORT=53000 METRICS_PORT=59464 HOST=127.0.0.1
export SEED_USERS="${SEED_USERS:-2000}" SEED_CLUSTERS="${SEED_CLUSTERS:-4}"
# Gossip on for this run only (production keeps it off), with the fake moderation adapter and the
# limits relaxed so a load user can post (a real account waits 7 days and has 3 posts a day).
export GOSSIP_ENABLED=true TEXT_MODERATION_PROVIDER=fake GOSSIP_MIN_ACCOUNT_AGE_DAYS=0 GOSSIP_COOLDOWN_MINUTES=0
export GOSSIP_POSTS_PER_DAY=50 GOSSIP_FEED_DELAY_MINUTES=0 RATE_LIMIT_USER_MINUTE=6000
export GOSSIP_READ_PER_MINUTE=600 GOSSIP_REACT_PER_MINUTE=600 GOSSIP_PRECHECK_PER_MINUTE=600 GOSSIP_POST_PER_MINUTE=600
for try in 1 2 3 4 5; do (cd apps/api && node migrations/run.js up) && break; sleep 3; done
node apps/api/scripts/load-prepare.js --pairs 0 --hours 3
(cd apps/api && ROLE=serve exec node src/main.js > "../../$OUT/gossip-api-$ACTIVE.log" 2>&1) & API=$!
(cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec node src/main.js > "../../$OUT/gossip-worker-$ACTIVE.log" 2>&1) & WORKER=$!
trap 'kill $API $WORKER 2>/dev/null || true; compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
until curl -fsS http://127.0.0.1:53000/ready >/dev/null 2>&1; do sleep 0.5; done
sleep 5
REPORT="$OUT/gossip-$ACTIVE.txt"; : > "$REPORT"
docker run --rm --network host ${K6_CPUSET:+--cpuset-cpus $K6_CPUSET} -v "$PWD/load:/load:ro" -v "$PWD/$OUT:/out" -w /load/k6 \
  -u "$(id -u):$(id -g)" -e BASE_URL=http://127.0.0.1:53000 -e DURATION_S="$DURATION_S" -e ACTIVE="$ACTIVE" -e MODE="$ACTIVE" \
  grafana/k6:1.3.0 run --quiet --summary-export "/out/gossip-$ACTIVE-summary.json" gossip.js | tail -60 | tee -a "$REPORT" || true
{
  echo "-- rows"
  psql_ -c "SELECT status, count(*) FROM gossip.posts GROUP BY status ORDER BY 1"
  psql_ -c "SELECT 'unpublished outbox', count(*) FROM platform.outbox WHERE published_at IS NULL"
  echo "-- api metrics"
  curl -fsS http://127.0.0.1:59464/metrics | grep -E '^(vouch_dead_letter|vouch_outbox|vouch_gossip)' || true
} >> "$REPORT"
cat "$REPORT"
