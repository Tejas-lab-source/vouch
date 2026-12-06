# ADR 0059: Profile-based ranking, reasons and fairness (Phase 17, R3)

Status: accepted (decided without the owner under the Phase 17 run rules).

## Decisions

- **Filters (`discovery.candidateFilters`)**: `dealbreakers` runs in both directions on lookingFor (exact), smoking, diet _group_ (ADR 0052) and relationship-style _compatibility group_ (monogamy vs non-monogamous). `not_sure`, `prefer_not`, unanswered and hidden/matching-only-but-not-matchable styles never exclude. Languages and home state are never filters. Dealbreaker filters stay on when `recs.ranking.v1` is off: they are safety-of-preference, not ranking.
- **Scorers (0–1)**: intent, interests (Jaccard), lifestyle, language, relationship style; weights in `DISCOVERY_WEIGHT_*`. Recency, completeness, newUser, exposureCap are kept.
- **Congestion control**: a published view `matching.like_backlog_v` gives counts only of unanswered incoming likes; candidates above `RECS_CONGESTION_PENDING` are down-weighted.
- **Variety and exploration**: at most 3 in a row with the same top interest; one slot in five (`RECS_EXPLORATION_RATE`) is an exploration pick seeded per build. The slot kind is stored in `discovery.interactions.slot` and on the `deckServed` event.
- **Reasons**: 1–2 per entry computed at build time from data on both cards only, stored compactly in Redis next to the position (`pos|slot|why`) and returned as additive `why` on deck cards. Kinds: shared_interests, same_looking_for, shared_language, same_course, shared_lifestyle, same_college, new_here, same_campus. Never likes, likelihood, taste, hidden fields or dealbreakers.
- **Kill switch**: flag `recs.ranking.v1` (default on); off returns the pre-Phase-17 ranker and no reasons.

## Consequences

Contracts are additive; migrations expand-only (`like_backlog` view, `interactions.slot`).
