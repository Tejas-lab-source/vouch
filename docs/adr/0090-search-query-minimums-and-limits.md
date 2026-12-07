# ADR 0090: Search query minimums and limits (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

Anti-browsing rules, all server-side (zod, then the use case):

- A query needs a **name** of at least 3 letters (at least 2 after normalisation) **or at least 2 other filters** (college, year, course, age range, interests, home state; the two age bounds count as one). Otherwise `422 VALIDATION_FAILED` with a hint, and nothing is searched or counted.
- At most **20 results per page and 2 pages**. No totals anywhere. `hasMore` is a boolean on page 1 only.
- **30 searches per user per day** (`SEARCH_PER_DAY`), a per-minute limit (`SEARCH_PER_MINUTE`), and a daily cap on likes from search (`SEARCH_LIKES_PER_DAY`, default 20). At a limit the answer is the generic `RATE_LIMITED` ("Try again later"); no remaining counts are sent.
- "No results" is the same response whether nobody matched or everyone was hidden by safety rules.

All numbers are `SEARCH_*` env values (validated in `env.js`, documented in `.env.example`).

## As built (Phase 21 completion)

- The numbers live in `@vouch/contracts` (`SEARCH_LIMITS`) and, because the domain may not import contracts (`domain-pure` rule), are duplicated in `domain/query.js` with a test that keeps them equal. The web and mobile clients have a third copy (`SEARCH_CLIENT_LIMITS`) with the same kind of test.
- Letters are counted in any script (`\p{L}`), so a name in Devanagari counts; combining vowel signs are not letters.
- The env values are bounded (`SEARCH_PER_DAY` ≤ 1000, `SEARCH_PER_MINUTE` ≤ 120); production defaults are 30 and 6. The page-2 request is a normal search and counts against the same limits.
