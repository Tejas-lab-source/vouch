# ADR 0094: Search engine: Postgres pg_trgm, unaccent and fuzzystrmatch (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

**Choice.** Postgres, with `pg_trgm`, `unaccent` and `fuzzystrmatch`, over Elasticsearch/Meilisearch/Typesense. The data is small (one first name per person, a few facets), the privacy rules need the same transaction-level truth as the rest of the system (a separate index would be another copy of hidden data and a sync lag that leaks), and there is no new service to run or secure.

**Availability.** All three are trusted contrib extensions (usable by the database owner since PG 13) and are on Render Postgres' supported-extensions list; the migration `CREATE EXTENSION IF NOT EXISTS`. The owner must confirm on the production instance before turning `search.v1` on (runbook step).

**Index.** `profiles.profiles` gets a trigram GIN expression index on the normalised first name. The search module reads the masked view `profiles.search_people_v` (ADR 0089) plus `identity.search_users_v` (id, college, graduation year). It does **not** keep a second copy of profile data, so profile edits, privacy changes, college changes and deletion are reflected in the next query; only the name index is sync-free because it is a normal index. Discoverability is the search module's own table, read inside the same query. No index exists over any hidden field.

**Limits.** Edit-distance matching is not index-assisted; at beta scale (tens of thousands of profiles, always narrowed by cluster and college) a query stays within milliseconds. If it ever does not, add a first-letter prefilter or a precomputed phonetic key.

**Year.** The graduation year is compared only for public profiles (ADR 0089); a private profile can never be found by it.

## As built (Phase 21 completion)

- The extensions (`pg_trgm`, `unaccent`, `fuzzystrmatch`) are created by the platform migration `20261221100000_platform_search_role.sql`; the trigram GIN index is `profiles_search_name_trgm` on `profiles.search_norm(name)` for active profiles. Rebuild with `REINDEX INDEX CONCURRENTLY` (runbook).
- Index sync is by construction: nothing is copied. A name change, privacy change, hide or deletion is visible to the next search (tested). The corpus test that compares `profiles.search_norm` with `domain/name.js` is in `behaviour.integration.test.js`.
- **Owner action before `search.v1` is on in production:** confirm the three extensions are available on the production Postgres (the migration will fail loudly if not), and run the k6 script `load/k6/search.js` against a staging database with real volume; the in-process p95 in the completion report is on a small data set.
