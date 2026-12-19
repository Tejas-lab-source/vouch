# ADR 0129: Redis split by use, and every cache key expires

Status: accepted — owner approved (Phase 27 request, 2026-12-17).

## Context

One Key Value instance (`vouch-kv`, `noeviction`) holds BullMQ queues, every cache and the
Socket.IO adapter's pub/sub. `noeviction` is required for queues, but it means a key without an
expiry is never removed, and a full instance fails all writes, queues included. The Phase 27
audit found one unbounded key family (the block cache) and one non-atomic expiry.

## Decision

1. Every cache-like Redis key has a TTL. Keys that are permanent on purpose are few, bounded,
   listed in `docs/ops/redis.md`, and marked in code with a `redis-ttl: <reason>` comment. The
   test `apps/api/test/platform/redis-ttl.test.js` enforces this for module adapters and the
   platform.
2. Three optional env vars split Redis by use: `REDIS_QUEUE_URL` (BullMQ), `REDIS_CACHE_URL`
   (command client: caches, flags, limits, sessions), `REDIS_SOCKET_URL` (Socket.IO adapter and
   server-side emits). Each defaults to `REDIS_URL`; with none set, clients and connections are
   unchanged. Socket emits use the socket Redis (a separate bounded client only when it differs
   from the cache Redis), so a split never breaks live delivery.
3. Readiness pings every distinct Redis in use.

## Consequences

- No behaviour change with one instance. The split is an ops change (env vars plus a restart),
  documented with triggers in `docs/ops/redis.md` and `docs/ops/scaling-plan.md`.
- The block cache now reloads from Postgres for people inactive for 7 days (one extra query on
  their next visit).
- A new Redis write without a TTL fails CI until it gets one or a documented reason.
