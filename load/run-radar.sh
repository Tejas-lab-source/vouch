#!/usr/bin/env bash
# Phase 18, Stage 6: Radar at the 20,000-student scale. 20,000 students in 20 campus clusters,
# ACTIVE of them with a session on (default 2,000 = 10%; 20000 = all of them at once), each pinging
# every 5 minutes, opening Nearby once a minute and waving every 10 minutes, plus a 10-second
# "lecture break" burst of Nearby calls. The API (ROLE=serve) and the worker run as host
# processes, Postgres and Redis as in load/compose.yml (the same arrangement as load/run-recs.sh).
#   load/run-radar.sh <duration_s> <active>
#   RADAR2=1 load/run-radar.sh ...  Radar 2.0 (Phase 29): presence ON, a position every 60 s,
#                                   Start Searching and the campus map every 5 minutes, Radar likes.
#   API_PIN, WORKER_PIN (taskset CPU lists) and K6_CPUSET pin the processes; API_NODE_ARGS adds node flags (e.g. --cpu-prof).
# Results: load/out/radar-<active>.json (k6), load/out/radar-<active>.txt (the numbers in the report).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
DURATION_S="${1:-300}"; ACTIVE="${2:-2000}"
OUT=load/out; mkdir -p "$OUT"
[ -f load/load.env ] || { echo "run load/run.sh once first (it writes load/load.env)"; exit 1; }
envval() { grep -m1 "^$1=" load/load.env | cut -d= -f2-; }
PW="$(envval LOAD_DB_PASSWORD)"
DB="postgres://vouch:${PW}@127.0.0.1:55432/vouch"
compose() { docker compose -f load/compose.yml --env-file load/load.env "$@"; }
psql_() { compose exec -T postgres psql -U vouch -d vouch -At "$@"; }
# 20,000 students do not fit the beta plan's 256 MB tmpfs Postgres: a 1 CPU, 2 GB database.
export LOAD_PG_CPUS="${LOAD_PG_CPUS:-1}" LOAD_PG_MEM="${LOAD_PG_MEM:-2G}" LOAD_PG_SHARED_BUFFERS="${LOAD_PG_SHARED_BUFFERS:-256MB}" LOAD_PG_CACHE="${LOAD_PG_CACHE:-1GB}"
compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --wait postgres redis
set -a; . <(grep -vE '^(JWT_SIGNING_KEYS|NODE_OPTIONS)=' load/load.env); set +a
export JWT_SIGNING_KEYS="$(envval JWT_SIGNING_KEYS)" JWT_ACTIVE_KID="$(envval JWT_ACTIVE_KID)"
export DATABASE_URL="$DB" REDIS_URL=redis://127.0.0.1:56379 PORT=53000 METRICS_PORT=59464 HOST=127.0.0.1
export SEED_USERS="${SEED_USERS:-20000}" SEED_CLUSTERS="${SEED_CLUSTERS:-20}"
# Radar on for this run only (production keeps it off). The 5-minute ping interval is NOT enforced
# here: the k6 scenario sends each student's pings 5 minutes apart on its own.
export RADAR_ENABLED=true RADAR_PING_MIN_SECONDS=0 RADAR_NEARBY_PER_MINUTE=600
export RADAR_ZONE_SECRET="$(head -c 32 /dev/urandom | base64)" RADAR_ANGLE_SECRET="$(head -c 32 /dev/urandom | base64)"
for try in 1 2 3 4 5; do (cd apps/api && node migrations/run.js up) && break; sleep 3; done
node apps/api/scripts/load-prepare.js --pairs 0 --hours 3
node apps/api/scripts/load-radar-prepare.js --active "$ACTIVE"
(cd apps/api && ROLE=serve exec ${API_PIN:+taskset -c $API_PIN} node ${API_NODE_ARGS:-} src/main.js > "../../$OUT/radar-api-$ACTIVE.log" 2>&1) & API=$!
(cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec ${WORKER_PIN:+taskset -c $WORKER_PIN} node src/main.js > "../../$OUT/radar-worker-$ACTIVE.log" 2>&1) & WORKER=$!
trap 'kill $API $WORKER 2>/dev/null || true; compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
until curl -fsS http://127.0.0.1:53000/ready >/dev/null 2>&1; do sleep 0.5; done
sleep 5
REPORT="$OUT/radar-$ACTIVE.txt"; : > "$REPORT"
redis_() { docker exec vouch-load-redis-1 redis-cli "$@"; }
echo "redis used_memory before: $(redis_ info memory | grep -m1 '^used_memory:' | tr -d '\r')" >> "$REPORT"
rm -f "$OUT/radar-$ACTIVE-lag.csv" "$OUT/radar-$ACTIVE-redis.csv" "$OUT/radar-$ACTIVE-cpu.csv"
sample() { while true; do
    echo "$(date +%s),$(redis_ info memory | grep -m1 '^used_memory:' | tr -d '\r' | cut -d: -f2)" >> "$OUT/radar-$ACTIVE-redis.csv" 2>/dev/null || true
    curl -fsS http://127.0.0.1:59464/metrics 2>/dev/null | grep -E '^vouch_event_loop_lag_seconds' | sed "s/^/$(date +%s) /" >> "$OUT/radar-$ACTIVE-lag.csv" || true
    docker stats --no-stream --format '{{.Name}},{{.CPUPerc}}' >> "$OUT/radar-$ACTIVE-cpu.csv" 2>/dev/null || true
    sleep 5; done; }
sample & SAMPLE=$!
docker run --rm --network host ${K6_CPUSET:+--cpuset-cpus $K6_CPUSET} -v "$PWD/load:/load:ro" -v "$PWD/$OUT:/out" -w /load/k6 \
  -u "$(id -u):$(id -g)" -e BASE_URL=http://127.0.0.1:53000 -e DURATION_S="$DURATION_S" -e ACTIVE="$ACTIVE" -e MODE="${RADAR2:+v2-}$ACTIVE" -e RADAR2="${RADAR2:-}" \
  grafana/k6:1.3.0 run --quiet --summary-export "/out/radar-$ACTIVE-summary.json" radar-20k.js | tail -50 || true
kill $SAMPLE 2>/dev/null || true
{
  echo "redis used_memory after: $(redis_ info memory | grep -m1 '^used_memory:' | tr -d '\r')"
  echo "redis used_memory_peak: $(redis_ info memory | grep -m1 '^used_memory_peak:' | tr -d '\r')"
  echo "redis keys: radar=$(redis_ --scan --pattern 'radar:*' | wc -l) total=$(redis_ dbsize)"
  echo "-- redis memory by key family (bytes, MEMORY USAGE summed, first two key segments)"
  redis_ eval 'local t={} for _,k in ipairs(redis.call("keys","*")) do local p=string.match(k,"^[^:]*:[^:]*") or k t[p]=(t[p] or 0)+redis.call("memory","usage",k) end local o={} for p,n in pairs(t) do o[#o+1]=p..": "..n end table.sort(o) return o' 0
  echo "-- api metrics"
  curl -fsS http://127.0.0.1:59464/metrics | grep -E '^(vouch_dead_letter|vouch_outbox|vouch_redis_memory)' || true
  echo "-- rows"
  psql_ -c "SELECT 'radar waves and likes (swipes source radar)', count(*) FROM matching.swipes WHERE source = 'radar' UNION ALL
   SELECT 'matches', count(*) FROM matching.matches UNION ALL
   SELECT 'unpublished outbox', count(*) FROM platform.outbox WHERE published_at IS NULL"
} >> "$REPORT"
cat "$REPORT"
