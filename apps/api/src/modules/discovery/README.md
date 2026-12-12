# discovery

Ranked decks of eligible candidates from the viewer's campus cluster. Decks are precomputed by
a worker, kept in Redis and served from there; they are never computed on the request path.
No tables of its own: it reads published views (ADR 0014).

## Public API (`api.js`)

| Function                        | Returns                                                                |
| ------------------------------- | ---------------------------------------------------------------------- |
| `nextCards(viewerId)`           | `{ cards }`: the next page of up to 10 `ProfileCard`s                  |
| `wasServed(viewerId, targetId)` | Whether the target was served in the last 24 hours (matching, Phase 8) |

## HTTP routes

| Route          | Auth | Use case                                                     |
| -------------- | ---- | ------------------------------------------------------------ |
| `GET /v1/deck` | user | `getDeck`; `PROFILE_INCOMPLETE` unless the profile is active |

## Read path

1. Pop 10 ids from `discovery:deck:{uid}`. No deck yet: queue a build and return `cards: []`.
2. Drop blocked (`safety.blockPolicy`) and banned (`safety.bannedAmong`) users; hydrate through
   `profiles.api.getCards`, which skips anyone no longer active or deleted. One more pop fills
   the page if ids were dropped.
3. Add the shown ids to `discovery:served:{uid}`, count their exposure, and emit one
   `deck.served.v1` for the page.
4. Queue a refill when fewer than 20 remain.

## Deck worker (job `discovery.buildDeck`, queue `fast`, job id `deck-{uid}`)

1. **Candidate source** (SQL, replica when `DATABASE_REPLICA_URL` is set): up to 500 active
   people in the viewer's cluster only, with mutual gender and age preferences, not swiped
   (`matching.seen_v`), not blocked (`safety.block_pairs_v`), active accounts only
   (`identity.active_users_v`), most recently active first.
2. **`discovery.candidateFilters`** (owned here; each step reports what it removed):
   `excludeSelf`, `excludeSwiped`, `excludeBlocked`, `excludeInactive` (banned),
   `mutualPreferences`. They repeat the SQL's exclusions as an extension point and a second
   line of defence; steps that query have a 250 ms timeout (worker path only).
3. **`discovery.scorers`** (owned here): `recency`, `completeness`, `newUser`, `exposureCap`.
4. **`Ranker`** (`HandTunedRanker`): total = exposure gate × (base + Σ weight × score), the top 50,
   with the first 10 slots diversified. Scorer reasons are logged at debug level (`deck built`).
5. Write the deck (24 h TTL) and reset the served set.

Settings (`DISCOVERY_*`): weights base 0.25, recency 0.35, completeness 0.15, new user 0.25;
recency half-life 72 h; new-user boost for 7 days; exposure cap 300 per day; at most 3 boosted
new users in the first 10; no two cards in a row from the same college when another fits.

## Events

- **Emits:** `deck.served.v1`, one per page.
- **Consumes:** `user.blocked.v1` and `match.created.v1` remove the pair from both decks;
  `profile.updated.v1` rebuilds the user's own deck when their preferences, photos or status
  change (and drops it when the profile stops being active); `photo.approved.v1` rebuilds.

## Redis keys

- `discovery:deck:{uid}` (list, 24 h): up to 50 ranked ids.
- `discovery:served:{uid}` (set, 24 h): ids served, for swipe validation.
- `discovery:exposure:{yyyymmdd}:{uid}` (counter, 48 h): times shown today.

## Served set (fix, Phase 10)

A deck rebuild no longer deletes `discovery:served:{uid}`: the set keeps its own 24-hour TTL.
Before the fix, a refill queued right after a page was served could make those cards fail
with `NOT_SERVED`.

## Adapters

`pg/candidate-source.js`, `redis/deck-store.js`, `ranker/hand-tuned.js`, `jobs/builds.js`,
`events/consumers.js`, `http/routes.js`, `wiring.js`.

## Phase 24: clusters, college filter, versioned decks (ADRs 0113–0116, 0119, 0120)

- **Effective cluster**: candidates come from the viewer's discovery cluster (a visit) when `discovery.clusters.v1` is
  on for that viewer, else the home cluster. Students of other campuses who chose the viewer's cluster appear too
  (two-way visiting, D1) and are marked `visiting: true` on the card. `visitingOn` fails closed.
- **College rules** (`domain/college.js`): the viewer's filter and the candidate's visibility are both applied, both
  ways; `my_college` visibility is never bypassed.
- **Versioned decks** (ADR 0114): a deck is written with the settings version it was built for (Lua compare-and-set);
  an older build is refused (`vouch_deck_stale_discards_total{stage="build"}`) and the read path drops a deck whose
  version no longer matches (`stage="serve"`), falling back to the cold deck, never to a stale one.
- **Rebuild triggers** (ADR 0120): eligibility fields rebuild at priority 2, tuning fields (`profile_tuned`) are
  debounced by `DISCOVERY_REBUILD_DEBOUNCE_SECONDS`; an urgent request promotes a delayed job.
- **Unchanged**: scoring weights, scorers, ranker, taste/CF models and arrangement. Radar and Search keep the home
  cluster (D10). `same_campus` is shown only when home clusters match.
- Build failures are counted by reason (`vouch_deck_build_failures_total`).
