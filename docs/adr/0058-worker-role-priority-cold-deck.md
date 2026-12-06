# 0058 — A separate worker process, build priority and the cold deck

- Status: Accepted (Phase 17, Stage 0). Decided under the owner's instruction for this phase.

## Context

Phase 16's load run on the beta plan showed `GET /v1/deck` p95 near 345 ms during the burst of
100 swipes. The assumption was that deck builds, event consumers and jobs share the API's one
core. This ADR separates them anyway (it is the right shape for the next stages, which add heavy
background work: taste counters, a nightly model, metrics jobs). Measurements are in the Phase 17
report; the burst result is described there honestly.

## Decision

- **A new role `serve`** (HTTP and sockets, no workers) joins `api`, `ws`, `worker` and `all`
  (`ROLE` gains a value: additive). Production runs `vouch-api` as `ROLE=serve` and a new Render
  background worker `vouch-worker` as `ROLE=worker` (consumers, jobs, outbox relay, schedules).
  Staging stays one `ROLE=all` process. `load/` mirrors it (`SPLIT=1`, the default).
- **Cost.** Worker on Standard (1 CPU, 2 GB) is about **$25 a month**; Starter (0.5 CPU,
  512 MB) about **$7 a month** is enough until roughly 1,000 active students. `render.yaml`
  asks for Standard (the load test needs a full core for deck builds), the owner may downsize.
- **Deck build priority.** BullMQ priorities: first and empty decks (`initial`) 1, eligibility
  changes 2, routine refills 5. A waiting job for the same student is promoted when a more
  urgent request arrives (job id stays `deck-{uid}`, so there is still one build per student).
- **TTL jitter.** A deck lives 24 h plus or minus a random 2 h, so decks built together (a launch
  night, a recovery) do not expire together.
- **First deck.** Already built on `profile.onboarded.v1` (ADR 0053); it now runs at priority 1.
- **Cold deck.** If Redis is unavailable, or the student has no deck yet, `GET /v1/deck` serves a
  small list from Postgres instead of `cards: []`. Per cluster, the 300 most recently active
  people are read once a minute and ranked by the profile scorers that need no viewer (recency,
  completeness, new user); a request filters that list in memory (both people's preferences, only
  my college), drops swiped people (one query), and the normal read path then re-checks blocks,
  bans and only-my-college. Served marks and exposure counts are best effort. After one Redis
  failure the process skips Redis for 5 seconds, so a Redis outage does not make every request
  wait for a timeout.

## Consequences

- One more Render service. The API's Redis dependency stays soft for `GET /v1/deck`.
- The first page for a brand-new student is no longer empty: it is the cold deck, then the real
  deck replaces it on the next request.
