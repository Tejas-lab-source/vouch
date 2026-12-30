# Feature 12 · Discovery and recommendations (the deck)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The Discover tab shows a stack of profile cards, called the **deck**, one at a time. A background
job builds each member's deck ahead of time. It finds people who could be a fit, removes anyone
who should not be shown, scores the rest and stores the best 50 in Redis. Opening Discover reads
10 cards from that list. Each card can say why it was picked, for example "same college".

Real-life example: a librarian prepares a shelf of books for you every night, so in the morning
you just take books from the shelf instead of waiting while someone searches the whole library.

## 2. Status and flag

**Status: Working.** The deck has no on/off flag. The parts of the ranking have flags (code
defaults from `apps/api/src/platform/flag-registry.js`):

| Flag               | Default                      | What it switches                                                                                   |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `recs.ranking.v1`  | on                           | The newer profile scorers, reasons, variety and exploration. Off means the older 4-scorer ranking. |
| `recs.learning`    | off                          | Learning from the member's own swipes ("taste").                                                   |
| `recs.cf`          | off                          | Collaborative filtering ("people like you also liked"), which needs the Python trainer.            |
| `recs.experiments` | on                           | A/B tests started by staff.                                                                        |
| `recs.tracking`    | on (`RECS_TRACKING_ENABLED`) | Storing client signals such as "viewed photo 2".                                                   |

**Partly built:** collaborative filtering only works after the nightly trainer
(`apps/recs-trainer`, a Python app) has enough data. `render.yaml` runs it at `30 22 * * *` UTC
(04:00 India time), and it stays off without its database secret. I cannot see the production
Admin flags; these are the code defaults only.

## 3. What the user sees

1. They open Discover (`DiscoverPage` → `DeckWidget`). Cards appear at once.
2. A card shows the photo, first name, age, college and a few details. It may show a reason chip
   such as "Same college" or "New here".
3. They swipe ([feature 14](14-swipes-and-likes.md)). When few cards are left, more are fetched.
4. If nobody fits, they see an empty state.
5. In Settings → Privacy they can turn off personalisation or reset their recommendations.

## 4. Sequence diagrams

### Opening Discover (the read path)

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (DeckWidget)
  participant A as API discovery
  participant R as Redis
  participant P as Postgres
  participant Q as Queue fast
  W->>A: GET /v1/deck
  A->>R: pop 10 ids from discovery:deck:{uid}
  A->>P: one read check (active, settings, bans) + blocks
  A->>A: profiles.getCardsFor (cards from the cache)
  A->>R: mark served, count exposure
  A->>P: outbox deck.served.v1
  A->>Q: refill build if fewer than 20 left
  A-->>W: 10 cards with reasons
```

### Building a deck (the background job)

```mermaid
sequenceDiagram
  autonumber
  participant Q as Job discovery.buildDeck
  participant P as Postgres
  participant F as Filters pipeline
  participant S as Scorers pipeline
  participant K as Ranker
  participant R as Redis
  Q->>P: viewer + up to 500 candidates
  Q->>F: remove self, swiped, blocked, banned, wrong preferences, college rule, dealbreakers
  Q->>S: score each candidate
  Q->>K: weighted total, caps, variety, exploration
  K-->>Q: top 50
  Q->>R: write deck (only if the settings version still matches)
```

## 5. Full code flow

### Building

1. **When:** `createBuildQueue` (`apps/api/src/modules/discovery/adapters/jobs/builds.js`) →
   `enqueueBuild(userId, reason)` adds the job `discovery.buildDeck` to the `fast` queue with
   `jobId: deck-{userId}`. Only one build can wait per member. Reasons have priorities
   (`BUILD_PRIORITY` in `apps/api/src/modules/discovery/domain/deck.js`): a first deck goes before
   a routine refill. Ranking-only edits (`profile_tuned`) wait 30 seconds, so several quick edits
   make only one build. Builds are queued by `onProfileOnboarded`, `onProfileUpdated`,
   `onPhotoApproved` and `onSettingsChanged` (`apps/api/src/modules/discovery/application/consumers.js`),
   by a refill on read, and by the personalisation controls.
2. **`apps/api/src/modules/discovery/application/build-deck.js` → `makeBuildDeck` → `build`:**
   - `source.viewer(userId, now)` reads the viewer. If they are not eligible, the deck is dropped.
   - `source.candidates(viewer, now, DECK.candidateLimit)` (500) runs one query over the
     published views (`apps/api/src/modules/discovery/adapters/pg/candidate-source.js`).
   - **Filters** (`filter` → pipeline `discovery.candidateFilters`, registered in
     `apps/api/src/modules/discovery/adapters/wiring.js`): `excludeSelf`, `excludeSwiped`,
     `excludeBlocked`, `excludeInactive` (banned), `mutualPreferences` (each wants the other's
     gender and age), `sameCollege` (the college filter and visibility,
     [feature 13](13-discovery-settings-and-clusters.md)) and `dealbreakers`. The matching module
     adds `excludeBufferedPasses` (passes not yet saved).
   - `exposure.prefetch` and `backlog.prefetch` load counts used by the caps.
   - Flags and the experiment variant (`experimentsApi.variantFor`) are read. If allowed,
     `tasteApi.forBuild` (learning) and `cfApi.forBuild` (collaborative filtering) load their data.
   - **Scorers** (pipeline `discovery.scorers`): `recency`, `completeness`, `newUser` (the "cold"
     scorers), `exposureCap`, `intent`, `interests`, `lifestyle`, `language`, `relationshipStyle`,
     `congestion`, `cfScorer` and `relevanceScorer`. Each returns a score and a reason, or "does
     not apply".
   - **Ranker:** `createHandTunedRanker` (`apps/api/src/modules/discovery/adapters/ranker/hand-tuned.js`)
     → `rank` (`apps/api/src/modules/discovery/domain/ranking.js`). It adds the scores into a
     weighted total. Then it applies four fairness rules:
     - people shown too often are pushed down (the exposure cap);
     - only a few new users can sit at the top;
     - at most 3 cards in a row share the same top interest;
     - every few slots, an "exploration" card from outside the top is mixed in.

     With `recs.ranking.v1` off, only `LEGACY_SCORERS` count.

   - `reasonsFor` / `encodeReasons` (`apps/api/src/modules/discovery/domain/reasons.js`) store the
     "why" for each card.
   - `decks.write(...)` (`apps/api/src/modules/discovery/adapters/redis/deck-store.js`) writes
     the top `DECK.size` (50) to `discovery:deck:{uid}` with the settings version. It is a
     compare-and-set: if the member changed their settings during the build, the write is refused
     and a new build is queued.
   - It warms the card cache for the first two pages (`profiles.getCardsFor`).

### Reading

3. **Web:** `apps/web/src/widgets/deck/DeckWidget.jsx` uses `useDeck`
   (`packages/features-core/src/deck/index.js`) → `getDeck` (`GET /v1/deck`). New pages are
   added with `mergePage`. A swiped card is removed with `removeCard`.
4. **API:** `apps/api/src/modules/discovery/application/next-cards.js` → `makeNextCards` →
   `getDeck` → `nextCards`:
   - `take` → `decks.popWithVersion(viewerId, 10)` pops ids from Redis.
   - `source.readCheck` (one statement) and `safety.blockPolicy.blockedAmong` check the ids
     again at read time. A viewer who is no longer active → `PROFILE_INCOMPLETE`.
   - A deck built for older settings is dropped, a build is queued, and the cold deck is used.
   - `profiles.getCardsFor` returns only the cards the viewer may see
     ([feature 11](11-profile-privacy.md)). Visitors from another cluster are marked
     `visiting`.
   - **No deck or Redis down:** it queues a build (waiting at most 300 ms) and serves the **cold
     deck** (`makeColdDeck`, `apps/api/src/modules/discovery/application/cold-deck.js`): a simple
     ranking from Postgres. If Redis fails, it is not tried again for 5 seconds.
   - If ids were dropped, it pops once more to fill the page.
   - `decks.markServed` and `decks.countExposure` (Redis), then it emits **`deck.served.v1`**
     with the positions, used for learning.
   - Fewer than `DECK.refillBelow` (20) left → `enqueueBuild(viewerId, 'refill')`.
   - Reasons are attached. A preview card only gets reasons that reveal nothing hidden
     (`PREVIEW_SAFE_REASONS`).

### Learning and controls

5. **Signals:** `POST /v1/discovery/signals` → `discovery.postSignals`
   (`apps/api/src/modules/discovery/application/interactions.js`): at most a batch size, rate
   limit `signals:{viewerId}` (fail closed). Only cards that were really served count
   (`decks.wasServed`). They go to the `discovery.interactions` tables (one table per month).
6. **Taste:** `apps/api/src/modules/discovery/application/taste.js` counts likes per trait. The
   job `discovery.tasteSnapshot` (every 5 minutes) copies the Redis counters to Postgres.
   `GET`/`PUT /v1/me/personalisation` switch learning off or on. `POST /v1/me/recommendations/reset`
   deletes the learned taste. Both queue a rebuild.
7. **Staff:** experiments (`/v1/admin/experiments`), fairness reports (`discovery.fairnessMonthly`)
   and daily metrics (`discovery.metricsDaily`) are in the admin console
   ([feature 34](34-admin-console.md)).

## 6. Data flow with fake examples

`GET /v1/deck`. The answer (one card, shortened):

```json
{
  "cards": [
    {
      "userId": "u_fake456",
      "view": "full",
      "name": "Diya",
      "age": 21,
      "college": "FakeTech",
      "photos": [{ "w400": "https://cdn.example/photos/k1…_400.webp" }],
      "why": [{ "kind": "same_college" }]
    }
  ]
}
```

`deck.served.v1`: `{ "viewerId": "…", "targetIds": ["…"], "servedAt": "…", "deckBuildId": "…", "positions": [0], "slots": [0] }`.

## 7. Tables and Redis keys

- Postgres: published views of profiles, identity and safety (read), and the discovery tables
  `interactions` (partitioned by month), `interactions_held`, `taste_counts`, `taste_settings`,
  `taste_summary`, `user_vectors`, `cf_models`, `experiments`, `experiment_assignments`,
  `recs_metrics_daily`, `fairness_reports` and `report_marks`.
- Redis: `discovery:deck:{uid}`, `discovery:served:{uid}`, `discovery:deckpos:{uid}`,
  `discovery:deckver:{uid}`, `discovery:minver:{uid}`, `discovery:deckbuild:{uid}` and
  `discovery:exposure:{day}:{uid}`. Decks last 24 hours ± 2 hours (`DECK.ttlSeconds`,
  `ttlJitterSeconds`). See [03-database](../03-database.md).

## 8. External services

None at request time. The Python trainer reads and writes Postgres directly.

## 9. Security checks and limits

- Every id is checked again at read time: active, settings, blocks and bans.
- Cards go through the one access rule (`profileView`).
- Signals are accepted only for cards actually served, with a rate limit.
- A deck for old settings is never served.

## 10. What can go wrong

| Problem            | What happens                         | User sees                     |
| ------------------ | ------------------------------------ | ----------------------------- |
| No deck yet        | Cold deck from Postgres              | Cards, without reasons        |
| Redis down         | Cold deck, retried after 5 s         | Cards                         |
| Profile not active | `PROFILE_INCOMPLETE`                 | The completion hub            |
| Nobody fits        | Empty list                           | An empty state                |
| A build fails      | The job retries; a metric is counted | The old deck or the cold deck |

## 11. Tests that cover it

- `apps/api/test/modules/discovery/deck.integration.test.js`, `ranking.test.js` and
  `steps.test.js`.
- `apps/api/test/modules/discovery/stage0.test.js`, `stage1.test.js` and `interactions.test.js`.
- `apps/recs-trainer/tests/` (Python).

## 12. Summary

1. A background job builds a deck of 50 and stores it in Redis.
2. Filters remove people who must not be shown, and scorers and the ranker order the rest.
3. `GET /v1/deck` pops 10, checks them again, and returns cards with reasons.
4. Without a deck, or with Redis down, a cold deck from Postgres is served.
5. Learning and collaborative filtering are off by default.
