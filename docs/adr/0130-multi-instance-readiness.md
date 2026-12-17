# ADR 0130: Multi-instance readiness

Status: accepted — owner approved (Phase 27 request, 2026-12-17).

## Context

Production runs one `vouch-api` (`ROLE=serve`) and one `vouch-worker`. Growth or a single point
of failure will call for more API instances, later more workers. Phase 27 asked whether the
code is correct with two or more of each before any plan changes.

## Decision

1. Any number of API and worker instances may run against one Postgres and one Redis. The rules
   that make this safe are kept as invariants:
   - socket delivery goes through the Socket.IO Redis adapter, WebSocket transport only (no
     sticky sessions);
   - no per-user state in process memory across requests; in-process caches hold only shared,
     short-lived data (at most a few minutes) or immutable mappings;
   - scheduled jobs are BullMQ job schedulers with fixed ids; events leave the outbox with
     `FOR UPDATE SKIP LOCKED` and de-duplicated job ids;
   - shared caches live in Redis and are invalidated there;
   - locks are Postgres transaction-level advisory locks.
2. `apps/api/test/modules/phase27/multi-instance.integration.test.js` runs an `all` runtime, a
   `serve` runtime and a second `worker` together and checks cross-instance socket delivery,
   block closure, flag invalidation, one broadcast and one audit row per event, and one
   scheduler per id. The harness gained `startInstance(env)` for this.
3. Plans and instance counts change only through the steps and triggers in
   `docs/ops/scaling-plan.md` (two API instances, Redis split, larger Postgres, read replica for
   deck candidates, socket Redis and a second worker).

## Consequences

- Graceful shutdown and client reconnect (already in place) are part of the contract: a deploy
  drains sockets over `SHUTDOWN_DRAIN_MS`; clients come back with jittered backoff and sync
  missed messages.
- New code that keeps per-user state in memory, or schedules work with timers instead of job
  schedulers, breaks this ADR; reviewers check for it.
- The read replica serves only discovery candidate reads; serve-time eligibility stays on the
  primary, so replica lag never shows a blocked or banned person.
