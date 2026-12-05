#!/usr/bin/env bash
# Phase 16: the k6 swipe scenario with the API as a host process (for machines that cannot build
# the API image). Postgres and Redis run as in load/compose.yml; the API gets no CPU limit unless
# you pin it (`taskset`). Compare tracking on and off:
#   load/run-host.sh <duration_s> <scale> <on|off>
#   SPLIT=1 (default) runs a ROLE=serve API and a ROLE=worker process (Phase 17); SPLIT=0 runs one
#   ROLE=all process. API_PIN and WORKER_PIN pin each to CPUs (taskset).
# Results: load/out/host-<on|off>.json (k6 summary) and the outbox, dead-letter and row counts.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
DURATION_S="${1:-120}"; SCALE="${2:-0.16}"; MODE="${3:-on}"
OUT=load/out; mkdir -p "$OUT"
[ -f load/load.env ] || { echo "run load/run.sh once first (it writes load/load.env)"; exit 1; }
envval() { grep -m1 "^$1=" load/load.env | cut -d= -f2-; }
PW="$(envval LOAD_DB_PASSWORD)"
DB="postgres://vouch:${PW}@127.0.0.1:55432/vouch"
compose() { docker compose -f load/compose.yml --env-file load/load.env "$@"; }
compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --wait postgres redis
set -a; . <(grep -vE '^(JWT_SIGNING_KEYS|NODE_OPTIONS)=' load/load.env); set +a
export JWT_SIGNING_KEYS="$(envval JWT_SIGNING_KEYS)" JWT_ACTIVE_KID="$(envval JWT_ACTIVE_KID)"
export DATABASE_URL="$DB" REDIS_URL=redis://127.0.0.1:56379 ROLE="$([ "${SPLIT:-1}" = 1 ] && echo serve || echo all)" PORT=53000 METRICS_PORT=59464 HOST=127.0.0.1
# The first start of a tmpfs Postgres restarts once after it reports healthy: retry.
for try in 1 2 3 4 5; do (cd apps/api && node migrations/run.js up) && break; sleep 3; done
node apps/api/scripts/load-prepare.js --pairs 500 --hours 3
RECS_TRACKING_ENABLED=$([ "$MODE" = on ] && echo true || echo false)
export RECS_TRACKING_ENABLED
(cd apps/api && exec ${API_PIN:+taskset -c $API_PIN} node ${API_NODE_ARGS:-} src/main.js > "../../$OUT/host-api-$MODE.log" 2>&1) & API=$!
trap 'kill $API ${WORKER:-} 2>/dev/null || true; compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
if [ "${SPLIT:-1}" = 1 ]; then
  (cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec ${WORKER_PIN:+taskset -c $WORKER_PIN} node src/main.js > "../../$OUT/host-worker-$MODE.log" 2>&1) & WORKER=$!
fi
until curl -fsS http://127.0.0.1:53000/ready >/dev/null 2>&1; do sleep 0.5; done
# Real students get a first deck when they onboard; the synthetic ones get it here (Phase 17).
(cd apps/api && node scripts/load-warm.js)
sleep 5
lag() { # sampled every 5 s: unpublished outbox and the age of the oldest (dead letters: see the end)
  while true; do
    compose exec -T postgres psql -U vouch -d vouch -At -F, -c \
      "SELECT now(), (SELECT count(*) FROM platform.outbox WHERE published_at IS NULL),
 coalesce((SELECT extract(epoch FROM now()-min(created_at)) FROM platform.outbox WHERE published_at IS NULL),0)::int" >> "$OUT/host-$MODE-lag.csv" 2>/dev/null || true
    sleep 5
  done
}
rm -f "$OUT/host-$MODE-lag.csv" "$OUT/host-$MODE-pgcpu.csv"
pgcpu() { # Postgres container CPU, percent of one core, every 3 s
  while true; do docker stats --no-stream --format '{{.CPUPerc}}' vouch-load-postgres-1 | tr -d '%' >> "$OUT/host-$MODE-pgcpu.csv" 2>/dev/null || true; sleep 1; done
}
pgcpu & PGCPU=$!
lag & LAG=$!
docker run --rm --network host ${K6_CPUSET:+--cpuset-cpus $K6_CPUSET} -v "$PWD/load:/load:ro" -v "$PWD/$OUT:/out" -w /load/k6 \
  -u "$(id -u):$(id -g)" -e BASE_URL=http://127.0.0.1:53000 -e DURATION_S="$DURATION_S" \
  -e RAMP_S=10 -e SCALE="$SCALE" -e SIGNALS=$([ "$MODE" = on ] && echo 1 || echo 0) \
  grafana/k6:1.3.0 run --quiet --summary-export "/out/host-$MODE.json" beta-10x.js | tail -40 || true
sleep 15; kill $LAG $PGCPU 2>/dev/null || true
compose exec -T postgres psql -U vouch -d vouch -At -c \
  "SELECT 'interactions', count(*) FROM discovery.interactions UNION ALL
   SELECT 'unpublished outbox', count(*) FROM platform.outbox WHERE published_at IS NULL"
echo "dead-letter jobs (metrics):"; curl -fsS http://127.0.0.1:59464/metrics | grep -E '^vouch_dead_letter_jobs' || true
