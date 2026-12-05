#!/usr/bin/env bash
# Phase 17, Stage 5: 20,000 students in 20 campus clusters, 20 swipes a second plus a burst of 100,
# with ranking and learning ON (R3 + R4 + collaborative filtering) or OFF (all three flags off).
# The API (ROLE=serve) and the worker (ROLE=worker) run as host processes, Postgres and Redis as in
# load/compose.yml (the same arrangement as load/run-host.sh).
#   load/run-recs.sh <duration_s> <on|off>
# Results: load/out/recs-<mode>.json (k6), load/out/recs-<mode>.txt (the numbers in the report).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
DURATION_S="${1:-180}"; MODE="${2:-on}"
OUT=load/out; mkdir -p "$OUT"
[ -f load/load.env ] || { echo "run load/run.sh once first (it writes load/load.env)"; exit 1; }
envval() { grep -m1 "^$1=" load/load.env | cut -d= -f2-; }
PW="$(envval LOAD_DB_PASSWORD)"
DB="postgres://vouch:${PW}@127.0.0.1:55432/vouch"
compose() { docker compose -f load/compose.yml --env-file load/load.env "$@"; }
psql_() { compose exec -T postgres psql -U vouch -d vouch -At "$@"; }
# 20,000 students do not fit the beta plan's 256 MB tmpfs Postgres: a 1 CPU, 2 GB database (about the Render Standard plan).
export LOAD_PG_CPUS="${LOAD_PG_CPUS:-1}" LOAD_PG_MEM="${LOAD_PG_MEM:-2G}" LOAD_PG_SHARED_BUFFERS="${LOAD_PG_SHARED_BUFFERS:-256MB}" LOAD_PG_CACHE="${LOAD_PG_CACHE:-1GB}"
compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --wait postgres redis
set -a; . <(grep -vE '^(JWT_SIGNING_KEYS|NODE_OPTIONS)=' load/load.env); set +a
export JWT_SIGNING_KEYS="$(envval JWT_SIGNING_KEYS)" JWT_ACTIVE_KID="$(envval JWT_ACTIVE_KID)"
export DATABASE_URL="$DB" REDIS_URL=redis://127.0.0.1:56379 PORT=53000 METRICS_PORT=59464 HOST=127.0.0.1
export SEED_USERS="${SEED_USERS:-20000}" SEED_CLUSTERS="${SEED_CLUSTERS:-20}" RECS_TRACKING_ENABLED=true
for try in 1 2 3 4 5; do (cd apps/api && node migrations/run.js up) && break; sleep 3; done
node apps/api/scripts/load-prepare.js --pairs 0 --hours 3
node apps/api/scripts/load-recs-prepare.js
FLAG=$([ "$MODE" = on ] && echo true || echo false)
for key in recs.ranking.v1 recs.learning recs.cf; do
  psql_ -c "INSERT INTO platform.feature_flags (key, enabled, rules) VALUES ('$key', $FLAG, '[]')
            ON CONFLICT (key) DO UPDATE SET enabled = $FLAG" >/dev/null
done
(cd apps/api && ROLE=serve exec node src/main.js > "../../$OUT/recs-api-$MODE.log" 2>&1) & API=$!
(cd apps/api && ROLE=worker PORT=53001 METRICS_PORT=59465 exec node src/main.js > "../../$OUT/recs-worker-$MODE.log" 2>&1) & WORKER=$!
trap 'kill $API $WORKER 2>/dev/null || true; compose down -v --remove-orphans >/dev/null 2>&1 || true' EXIT
until curl -fsS http://127.0.0.1:53000/ready >/dev/null 2>&1; do sleep 0.5; done
# First decks for the students who will swipe (real students get theirs when they onboard).
WARM_LIMIT=3000 WARM_TIMEOUT_S=900 node apps/api/scripts/load-warm.js
sleep 5
size() { psql_ -c "SELECT relname, pg_total_relation_size(c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'discovery' AND c.relkind = 'r' ORDER BY 1"; }
size > "$OUT/recs-$MODE-size-before.txt"
REPORT="$OUT/recs-$MODE.txt"; : > "$REPORT"
redis_() { docker exec vouch-load-redis-1 redis-cli "$@"; }
echo "redis used_memory before: $(redis_ info memory | grep -m1 '^used_memory:' | tr -d '\r')" >> "$REPORT"
lag() { while true; do psql_ -F, -c "SELECT now(), (SELECT count(*) FROM platform.outbox WHERE published_at IS NULL),
 coalesce((SELECT extract(epoch FROM now()-min(created_at)) FROM platform.outbox WHERE published_at IS NULL),0)::int" >> "$OUT/recs-$MODE-lag.csv" 2>/dev/null || true
    curl -fsS http://127.0.0.1:59465/metrics 2>/dev/null | grep -E '^vouch_taste_lag_seconds' | sed "s/^/$(date +%s) /" >> "$OUT/recs-$MODE-tastelag.txt" || true
    sleep 3; done; }
rm -f "$OUT/recs-$MODE-lag.csv" "$OUT/recs-$MODE-tastelag.txt"
lag & LAG=$!
docker run --rm --network host -v "$PWD/load:/load:ro" -v "$PWD/$OUT:/out" -w /load/k6 \
  -u "$(id -u):$(id -g)" -e BASE_URL=http://127.0.0.1:53000 -e DURATION_S="$DURATION_S" -e MODE="$MODE" \
  grafana/k6:1.3.0 run --quiet --summary-export "/out/recs-$MODE-summary.json" recs-20k.js | tail -40 || true
sleep 15; kill $LAG 2>/dev/null || true
{
  echo "redis used_memory after: $(redis_ info memory | grep -m1 '^used_memory:' | tr -d '\r')"
  echo "redis keys: taste=$(redis_ --scan --pattern 'discovery:taste:*' | wc -l) summaries=$(redis_ --scan --pattern 'discovery:tastesum:*' | wc -l) decks=$(redis_ --scan --pattern 'discovery:deck:*' | wc -l)"
  echo "-- worker metrics"
  curl -fsS http://127.0.0.1:59465/metrics | grep -E '^(vouch_deck_build_seconds|vouch_taste_lag|vouch_taste_errors|vouch_taste_reloads|vouch_dead_letter|vouch_cf_|vouch_outbox)' || true
  echo "-- api metrics"
  curl -fsS http://127.0.0.1:59464/metrics | grep -E '^(vouch_dead_letter|vouch_outbox)' || true
  echo "-- rows"
  psql_ -c "SELECT 'interactions', count(*) FROM discovery.interactions UNION ALL
   SELECT 'unpublished outbox', count(*) FROM platform.outbox WHERE published_at IS NULL UNION ALL
   SELECT 'taste_counts', count(*) FROM discovery.taste_counts UNION ALL
   SELECT 'taste_summary', count(*) FROM discovery.taste_summary UNION ALL
   SELECT 'user_vectors', count(*) FROM discovery.user_vectors"
} >> "$REPORT"
size > "$OUT/recs-$MODE-size-after.txt"
cat "$REPORT"
