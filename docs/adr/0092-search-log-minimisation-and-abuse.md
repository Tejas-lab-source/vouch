# ADR 0092: Search log minimisation and abuse detection (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

**What is stored.** Not the query. Per search, `search.activity` keeps: the searcher, a keyed hash of the _normalised filter set_ (`HMAC(SEARCH_LOG_SECRET, canonical filters)`), a hashed "shape" of the name (first letters only), the count of filters, and the ids of the (at most 3) targets the search resolved to when it narrowed to a handful. Retention `SEARCH_LOG_RETENTION_DAYS` (30), purged nightly by `search.purgeActivity`. It is never in request logs, Sentry or metric labels (the routes are on the no-body-logging list, like Radar and Gossip), and it is not part of `GET /v1/me/export` (it is security telemetry about the account's behaviour, not data the person provided; the export carries only their discoverability setting and likes).

**Detection, silent to the user.** Counters in Redis plus the activity table drive `search.anomaly.v1` (user id, kind, count only) for: (a) the same narrow query resolving to the same target repeatedly; (b) a search that _would have_ matched someone who blocked the searcher or passed them (checked server-side, never reflected); (c) many distinct narrow query variants in a short window; (d) hitting limits repeatedly. Safety turns the event into an admin review-queue entry (anomaly summary only; the raw filters are not stored, so there is nothing for a moderator to read except an audited detail view of the hashed shapes and target ids) and, past a threshold, an automatic `search` feature restriction through the Phase 18 mechanism. The restricted user sees only the generic `FEATURE_RESTRICTED`.
