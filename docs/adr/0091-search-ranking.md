# ADR 0091: Search ranking without leaking counts (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

Results are ranked by **how many of the provided filters match** (best first). Ties are broken by a stable pseudo-random key, `HMAC-SHA256(secret, searcher | target | UTC day)`: never alphabetical, never by signup time or activity. The secret is `SEARCH_RANK_SECRET` (a fixed development value outside production; without it in production search is off). The score is never sent. Page 2 is a slice of the same ranking, so it is stable for the day.

A name match counts as one filter. Fuzzy name matching: names are normalised (lower case, unaccented, first token, aspirates and long vowels folded, repeated letters collapsed: "Sneha", "Snehaa", "Sneeha" and "Snea" meet), then matched by prefix, trigram similarity or edit distance 1 to 2 for longer names.
