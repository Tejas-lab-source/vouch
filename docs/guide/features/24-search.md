# Feature 24 · People search

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

People search lets a student look for someone by first name, or by filters such as college,
graduation year, course, age, interests or home state. Only people who **chose** to be findable
appear. Results show first names only, and the feature is built so it cannot be used to stalk
someone: strict limits, no counts, and alerts on suspicious search patterns.

## 2. Status and flag

**Status: Built but switched off.** Code defaults (`apps/api/src/platform/flag-registry.js`,
`packages/contracts/src/env.js`):

| Flag / setting                                          | Default                                      |
| ------------------------------------------------------- | -------------------------------------------- |
| `search.v1` (`SEARCH_ENABLED`)                          | off                                          |
| `search.cross_college` (`SEARCH_CROSS_COLLEGE_ENABLED`) | off (search only your own college)           |
| `SEARCH_PER_MINUTE` / `SEARCH_PER_DAY`                  | 6 / 30 searches                              |
| `SEARCH_LIKES_PER_DAY`                                  | 20 likes from search                         |
| `SEARCH_LIKE_WEEKS_PER_TARGET`                          | 1 (one like per person per week from search) |
| `SEARCH_ANOMALY_RESTRICT_COUNT`                         | 3 alerts in 7 days → automatic restriction   |
| `SEARCH_LOG_RETENTION_DAYS`                             | 30                                           |

Search also needs the secrets `SEARCH_RANK_SECRET` and `SEARCH_LOG_SECRET` (`crypto.ready`).
Without them it stays off. I cannot see the production Admin flags; these are the code defaults
only.

## 3. What the user sees

1. Settings ask "Who can find me in search?": Nobody, My college or All colleges. There is no
   default, and no choice counts as "Nobody". They can snooze the prompt.
2. On the Search page (`SearchPage`) they type a first name of at least 3 letters, or pick at
   least two filters. Otherwise they see "Add a name of at least 3 letters, or at least two
   filters (for example college and course)."
3. Results are cards with a first name and a "Liked" or "Matched" label. There is never a total
   count.
4. They can tap Like on a result. The answer is always "OK", whatever happened.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant A as API search
  participant P as Postgres
  participant D as discovery rules
  participant R as Redis
  U->>A: GET /v1/search/people?name=diya
  A->>A: gate, parseQuery, rate limits
  A->>P: people who chose to be findable and match
  A->>D: eligibleAmong (blocks, passes, privacy)
  A->>A: rank by matched filters, then keyed order
  A->>R: remember who was shown (1 hour)
  A->>P: keyed activity record, anomaly checks
  A-->>U: results (first names only)
  U->>A: POST /v1/search/like/{targetId}
  A->>R: was this person shown to me?
  A-->>U: { ok: true } (always)
```

## 5. Full code flow

1. **Client:** `apps/web/src/pages/search/SearchPage.jsx` uses
   `packages/features-core/src/search/index.js`: `useSearchEnabled`, `useSearchSettings`,
   `useUpdateSearchSettings`, `useSearchFilters`, `useSearchPeople` and `useSearchLike`.
2. **The gate:** `gate(ctx)` in `apps/api/src/modules/search/application/search.js`: active user
   (`FORBIDDEN`), `search.v1` on and secrets ready (`FEATURE_DISABLED`). `refuseIfRestricted`
   → `FEATURE_RESTRICTED` with no reason.
3. **Settings:** `PUT /v1/me/search-settings` → `search.putSettings` saves `discoverability` in
   `search.settings` and emits `search.discoverability_changed.v1`. `snoozePrompt` hides the
   prompt for a while.
4. **Filters:** `GET /v1/search/filters` → `search.getFilters` returns the lists for the filter
   menus (colleges only when `search.cross_college` is on).
5. **Search:** `GET /v1/search/people` → `search.searchPeople`:
   - `parseQuery` (`apps/api/src/modules/search/domain/query.js`) refuses queries that are too
     broad (`VALIDATION_FAILED` with `QUERY_HINT`). The name is made comparable by
     `normaliseName` (`apps/api/src/modules/search/domain/name.js`).
   - Rate limits `search:min:{uid}` and `search:day:{uid}`. A limit hit is also noted for abuse
     checks (`noteLimitHit`).
   - `resolve` runs the SQL: only people with `my_college` or `all_colleges`, then the shared
     visibility policy again, then `eligible` → discovery's `eligibleAmong`. Blocked people and
     people who passed you are removed.
   - `profiles.getCardsFor` builds the cards. `firstNameOnly` cuts the name to a first name.
   - Ranking: one point per matched filter, then a stable pseudo-random order from
     `crypto.order` (never alphabetical, never by sign-up time).
   - The shown people are saved in Redis `search:shown:{uid}` for 1 hour.
   - `afterSearch` writes a keyed record of the query **shape** (an HMAC, so the real query cannot
     be read back) to `search.activity`. Then it checks four warning patterns:
     - the same person searched for again and again;
     - searches that hit people who blocked you;
     - many name variants in a burst;
     - many limit hits.

     Each raises an alert at most once a day (`raise`, Redis
     `search:anom:{uid}:{kind}`), stored in `search.anomalies`, and emits `search.anomaly.v1`.
6. **Automatic restriction:** safety's `onSearchAnomaly`
   (`apps/api/src/modules/safety/adapters/wiring.js`) restricts search for a person with 3 or more
   alerts in 7 days ([feature 28](28-bans-restrictions-appeals.md)).
7. **Like from search:** `POST /v1/search/like/{targetId}` → `search.like`. It is "not an
   oracle": it always answers `{ ok: true }` with the same work. The like counts only if the
   person was in your results within the hour, is still eligible, you are within the daily limit
   and you have not liked them from search this week. Then `matching.searchLike` → the normal
   like flow ([feature 14](14-swipes-and-likes.md)).
8. **Events in:** `match.created.v1`, `feature.restricted.v1` and `user.deleted.v1` update or
   erase search data.
9. **Jobs:** `search.tick` every 10 minutes and `search.purgeActivity` at `23 3 * * *` (deletes
   activity older than 30 days).
10. **Staff:** `/v1/admin/search/anomalies` lists alerts. Opening one is logged
    (`search.anomaly_viewed`, and the activity read goes to the PII access log). Reviewing logs
    `search.anomaly_reviewed`.

## 6. Data flow with fake examples

`GET /v1/search/people?name=diya&page=1`:

```json
{
  "results": [
    {
      "card": { "id": "u-3…", "firstName": "Diya", "…": "card fields" },
      "relation": "none",
      "matchId": null
    }
  ],
  "hasMore": false
}
```

The routes log no query string and no body, and no answer carries a count of people.

## 7. Tables and Redis keys

`search.settings`, `search.activity` (keyed shapes, at most three people per record),
`search.anomalies`, plus the discovery and matching tables it reads. Redis: `search:min:{uid}`,
`search:day:{uid}`, `search:shown:{uid}`, `search:anom:{uid}:{kind}` and the like limits.

## 8. External services

None.

## 9. Security checks and limits

- You only appear if you chose to. No choice means "Nobody".
- Queries must be narrow: a 3-letter name, or two filters.
- 6 searches a minute and 30 a day. First names only, no counts.
- Likes only for people you were just shown, with the same answer every time.
- Search patterns that look like tracking raise alerts, and 3 alerts restrict the person.
- Query logs are keyed hashes kept 30 days. Staff reads are audited.

## 10. What can go wrong

| Problem           | Code                 | User sees                                                                                     |
| ----------------- | -------------------- | --------------------------------------------------------------------------------------------- |
| Query too broad   | `VALIDATION_FAILED`  | "Add a name of at least 3 letters, or at least two filters (for example college and course)." |
| Too many searches | `RATE_LIMITED`       | "Try again later"                                                                             |
| Restricted        | `FEATURE_RESTRICTED` | Search is not available                                                                       |
| Nobody matches    | —                    | An empty list                                                                                 |

## 11. Tests that cover it

- `apps/api/test/modules/search/`: `domain.test.js`, `search.integration.test.js`,
  `eligibility.integration.test.js`, `visible-fields.integration.test.js`,
  `behaviour.integration.test.js`, `abuse.integration.test.js` and `perf.integration.test.js`.
- `apps/web/e2e/search.spec.js`.

## 12. Summary

1. Find people by first name or filters. Off by default.
2. Only people who opted in appear, as first names, with no counts.
3. Ranking is by matched filters, then a keyed random order.
4. Likes from search count only for people just shown, with a fixed answer.
5. Suspicious patterns raise alerts and can restrict search automatically.
