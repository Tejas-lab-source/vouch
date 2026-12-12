# ADR 0114: Deck versioning and stale-deck prevention (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

- `profiles.discovery_settings_version integer NOT NULL DEFAULT 0` is incremented in the same
  transaction as every change of discovery cluster, college filter or college visibility.
- Each written deck stores its version in Redis (`discovery:deckver:{uid}`, same TTL as the deck).
- The build job reads **current** settings when it runs (never from the job payload). Before
  writing it re-reads the version; if it moved, the result is discarded (`stale_discards` metric)
  and a new build is queued. The write itself is a Lua compare-and-set against
  `discovery:minver:{uid}`, which a settings change raises right after its commit.
- Serving: `readCheck` (one SQL) returns the viewer's current version and effective cluster; if
  the deck's stored version differs the deck is treated as missing (dropped, rebuild queued, cold
  deck for the current cluster). `readCheck` also re-validates each popped card against the
  current effective cluster and college rules, so even a stale card can never be shown.
- A switch drops the deck and queues a build with priority `settings_changed` (as urgent as
  `eligibility_changed`).
- The served set survives rebuilds as before; a swipe still re-checks eligibility.

## Consequences

Only the latest version's deck is ever served. Redis or worker failures fall back to the cold deck,
which applies the same SQL eligibility, so no safety check is bypassed.
