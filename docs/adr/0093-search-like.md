# ADR 0093: Like from search (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

`POST /v1/search/like/{targetId}` always answers `{ ok: true }` with the same status and the same work, whether the target is eligible, ineligible, hidden, blocked, nonexistent or already liked (the Radar wave approach). A like counts only if the target is in the searcher's own current eligible set (the full search eligibility is run), the searcher is inside the like limits, and the searcher has not liked that person from search in the last 7 days. Everything else is dropped silently.

The like uses matching's like path (`matching.searchLike`, a sibling of `waveLike`), so a mutual like is an ordinary match and chat opens. It is stored with `swipes.source = 'search'` (a CHECK widened additively). A search like is **silent** like a Radar wave: not in "likes you have not answered" and not in the digest, so nobody is told that someone searched for them. A person the searcher had passed can be liked (the pass row becomes a like); it counts against the same limits. Nobody is notified of being searched, and there is no "who searched me".
