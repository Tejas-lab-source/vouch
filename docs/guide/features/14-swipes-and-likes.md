# Feature 14 · Swipes and likes

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

On a card, a member swipes right (**like**) or left (**pass**). A like is saved in Postgres at
once. If the other person already liked them, it becomes a match ([feature 15](15-matches.md)).
Passes are many and less important, so they wait in Redis first and are written in batches. The
Matches tab also shows how many people like you, without showing who.

## 2. Status and flag

**Status: Working.** There is no flag.

## 3. What the user sees

1. They swipe or press the ♥ or ✕ button. The card leaves at once. This is an "optimistic"
   update: the screen changes before the server answers.
2. If it is a match, the "It's a match!" dialog opens with "Send a message" and "Keep discovering".
3. If the request fails for a network reason, it is retried twice. After that, the card comes
   back.
4. On the Matches tab: "3 people like you. Keep swiping to find them."

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (DeckWidget)
  participant A as API matching
  participant R as Redis
  participant P as Postgres
  participant Q as Queue bulk
  W->>A: POST /v1/swipes {swipeId, targetId, direction}
  A->>A: target exists, not self, I am active, not blocked
  A->>R: was this card served to me?
  alt like
    A->>P: insert like + swipe.recorded.v1
    A->>P: lock the pair, check reverse like
    A-->>W: matched true or false
  else pass
    A->>R: push to matching:passes:buffer
    A-->>W: matched false
    Q->>P: every 5 s, write passes in batches of 500
  end
```

## 5. Full code flow

1. **Web:** `apps/web/src/widgets/deck/DeckWidget.jsx` calls `useSwipe`
   (`packages/features-core/src/swipe/index.js`) → `send(card, direction)`:
   - `onMutate` removes the card from the deck cache (`removeCard`).
   - `swipe` → `POST /v1/swipes` with a new `swipeId`. That is the idempotency key: a retried
     request with the same id gets the same answer.
   - `retry`: up to 2 more times for network or 5xx errors (`isRetryable`).
   - `onError`: puts the card back (`restoreCard`), except for final errors (`NOT_SERVED`,
     `BLOCKED`, `NOT_FOUND`, `PROFILE_INCOMPLETE`).
   - `onSuccess`: on a match it clears the `keys.matches()` cache and calls `onMatch`, which opens
     the match dialog (`showMatch`).
2. **API: `apps/api/src/modules/matching/application/swipe.js` → `makeSwipe` → `swipe`**
   (use case `matching.swipe`, idempotent):
   - `identity.getUsersByPublicIds` finds the target. Missing or deleted → `NOT_FOUND`.
   - Yourself → `VALIDATION_FAILED` "You cannot swipe yourself."
   - `profiles.isActive(me)` → `PROFILE_INCOMPLETE` if your profile is not active.
   - `safety.blockPolicy.isBlocked` → a blocked pair silently gets "no match", so the answer
     reveals nothing.
   - An existing active match → it returns that match.
   - `discovery.wasServed(me, target)` (Redis `discovery:served:{uid}`) → `NOT_SERVED` if the card
     was never shown to you. This stops scripts from liking everyone.
3. **Like:** `like(me, targetId)` runs in one transaction:
   - `stores.swipes.insertLike` inserts into `matching.swipes`. If the row is new, it emits
     **`swipe.recorded.v1`**.
   - `lockPair(tx, me, target)` (`apps/api/src/platform/locks.js`) takes a Postgres advisory lock
     for the pair. If both people like each other at the same moment, only one match is made.
   - `isBlocked` and `stores.swipes.pairState` run together under the lock.
   - `decideMatch` (`apps/api/src/modules/matching/domain/pair.js`): blocked → none; no reverse
     like, or they unmatched before → none; otherwise match.
   - A match → `stores.matches.createOrGet` and **`match.created.v1`** (see feature 15).
4. **Pass:** `pass(me, targetId)` → `passes.push`
   (`apps/api/src/modules/matching/adapters/redis/pass-buffer.js`: the Redis list `matching:passes:buffer` and
   the set `matching:passes:pending:{uid}`). If the buffer has 500 or more, a flush is queued at
   once.
   - The schedule `matching.flush-passes` (every 5 seconds) runs `flushPasses`
     (`apps/api/src/modules/matching/application/passes.js`). It takes up to 20 batches of
     `PASS_BATCH` (500) and queues `matching.writePasses` on the `bulk` queue.
   - `writePassesBatch` → `insertPasses` plus one `swipe.recorded.v1` per stored pass, then
     `passes.settle`.
   - Until a pass is written, the filter `excludeBufferedPasses` keeps that person out of new decks.
5. **Listeners of `swipe.recorded.v1`:** discovery (the interaction log and taste counters) and
   profiles (privacy metrics).
6. **Likes count:** `GET /v1/me/likes/count` → `matching.getLikesCount`
   (`apps/api/src/modules/matching/application/matches.js`) → `stores.swipes.likesInCount`. The web
   hook is `useLikesCount` (`packages/features-core/src/matches/index.js`).
7. **Other sources:** Radar likes (`radarSwipe`, `waveLike`) and search likes (`searchLike`) use
   the same `like` function with `source` `radar` or `search` ([features 23](23-radar.md) and
   [24](24-search.md)).
8. **Cleanup:** the daily job `matching.retentionTick` (`23 3 * * *`) removes old passes
   (`apps/api/src/modules/matching/application/retention.js`).

## 6. Data flow with fake examples

```json
{ "swipeId": "6f1c…", "targetId": "u_fake456", "direction": "like" }
```

The answer is `{ "matched": true, "matchId": "m-1…" }` or `{ "matched": false, "matchId": null }`.

## 7. Tables and Redis keys

`matching.swipes` (`swiper_id`, `target_id`, `direction`, `source`), `matching.matches` and
`platform.outbox`. Redis: `matching:passes:buffer`, `matching:passes:pending:{uid}`,
`discovery:served:{uid}` and the idempotency keys of `platform/use-case.js`.

## 8. External services

None.

## 9. Security checks and limits

- You can only swipe on a card you were served.
- A blocked pair always gets "no match", so you cannot detect a block.
- The advisory pair lock prevents duplicate matches.
- The idempotency key makes retries safe.
- Someone you unmatched never matches you again.

## 10. What can go wrong

| Problem            | Code                 | User sees                               |
| ------------------ | -------------------- | --------------------------------------- |
| Card not served    | `NOT_SERVED`         | The card stays gone                     |
| Profile not active | `PROFILE_INCOMPLETE` | The completion hub                      |
| Target deleted     | `NOT_FOUND`          | The card stays gone                     |
| Network error      | —                    | Retried twice, then the card comes back |

## 11. Tests that cover it

- `apps/api/test/modules/matching/matching.integration.test.js` and `unit.test.js`.
- `packages/features-core/test/hooks.test.jsx` (`useSwipe`).

## 12. Summary

1. A swipe is `POST /v1/swipes` with an idempotency key.
2. The server checks the target, your status, blocks and that the card was served.
3. A like is saved at once, and a reverse like under a pair lock makes a match.
4. Passes are buffered in Redis and written in batches every 5 seconds.
5. A likes count tells you how many people like you, without names.
