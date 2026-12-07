# ADR 0091: Search ranking without leaking counts (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

Results are ranked by **how many of the provided filters match** (best first). Ties are broken by a stable pseudo-random key, `HMAC-SHA256(secret, searcher | target | UTC day)`: never alphabetical, never by signup time or activity. The secret is `SEARCH_RANK_SECRET` (a fixed development value outside production; without it in production search is off). The score is never sent. Page 2 is a slice of the same ranking, so it is stable for the day.

A name match counts as one filter. Fuzzy name matching: names are normalised (lower case, unaccented, first token, aspirates and long vowels folded, repeated letters collapsed: "Sneha", "Snehaa", "Sneeha" and "Snea" meet), then matched by prefix, trigram similarity or edit distance 1 to 2 for longer names.

## As built (Phase 21 completion)

**Name-required semantics (decision recorded here).** When a name is given it **must** match: the fuzzy name key is the gate, and the other filters then only **add to the score**. When there is no name, **every** given filter must match (AND), and the score is the number of filters (all of them). So "name + course" returns people with that name, those with the course first; "course + home state" returns only people with both. This keeps results small and never returns someone who matches only some filters of a name-less search.

- Fuzzy name key (`profiles.search_norm`, JavaScript twin `domain/name.js`): first token, lower case, unaccented, `kh gh ch jh th dh bh ph sh ee oo ii uu` folded, `w→v`, repeated letters collapsed. A person matches when the key has the query key as a prefix, or trigram similarity is ≥ 0.45, or edit distance ≤ 1 (≤ 2 from 6 letters) on the prefix. Known limit: a dropped first-letter typo ("Snha" for "Sneha") does not match.
- The score is never sent. The tie-break key is `HMAC-SHA256(SEARCH_RANK_SECRET, searcher|target|UTC day)` read as a 48-bit number; the database's own cut (when more than 300 match) uses a per-searcher, per-day seed, never an alphabetical or signup order.
