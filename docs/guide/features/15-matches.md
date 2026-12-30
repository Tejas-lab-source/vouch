# Feature 15 · Matches

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

When two people like each other, a **match** is made. Both get a real-time "new match" message
and the first liker gets a push notification. A chat opens for the pair, and its id is the match
id. Either person can **unmatch**, which closes the chat for good.

## 2. Status and flag

**Status: Working.** There is no flag.

## 3. What the user sees

1. The second liker sees "It's a match!" at once.
2. The first liker gets a push "New match" and, if the app is open, the Matches tab updates by
   itself.
3. The Matches tab (`MatchesPage`) lists matches, newest first, with "Show more".
4. In a chat or on the match, "Unmatch" (`UnmatchButton`) asks for confirmation and removes the
   match.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant A as API matching
  participant O as Outbox / worker
  participant C as chat
  participant S as Socket gateway
  participant N as notifications
  participant D as discovery
  A->>O: match.created.v1
  O->>C: onMatchCreated: open the conversation
  C->>S: match.new to both users
  O->>N: onMatchCreated: push match.new to the first liker
  O->>D: record the match for learning
  Note over A: later: POST /v1/matches/{id}/unmatch
  A->>O: match.unmatched.v1
  O->>C: onMatchUnmatched: close the conversation
```

## 5. Full code flow

1. **Creating:** in `like` (`apps/api/src/modules/matching/application/swipe.js`, see
   [feature 14](14-swipes-and-likes.md)), `stores.matches.createOrGet` inserts into
   `matching.matches` with the pair in a fixed order (`canonicalPair`: the smaller id is
   `user_low`). It emits **`match.created.v1`** with `firstLikerId` and, for Radar or search,
   `source`.
2. **Listeners of `match.created.v1`:**
   - Chat `onMatchCreated` (`apps/api/src/modules/chat/application/consumers.js`) opens the
     conversation (`openConversation`), gets the card each person may see (`getCardsFor`), and
     after the commit sends the socket event `match.new` to each user (`sockets.emitToUser`).
   - Notifications `onMatchCreated` (`apps/api/src/modules/notifications/application/consumers.js`)
     queues the template `match.new`, or `match.radar` for a Radar match. It goes to the
     **first liker**, with `dedupeKey: match:{matchId}`. The second liker is already looking at
     the dialog.
   - Discovery, profiles and search also listen, for learning, metrics and the search exclusion
     list.
3. **Client update:** `packages/realtime/src/` handles `match.new` by clearing the
   `keys.matches()` cache, so the Matches tab refetches.
4. **Listing:** `apps/web/src/pages/matches/MatchesPage.jsx` → `useMatches`
   (`packages/features-core/src/matches/index.js`) → `GET /v1/matches?cursor=&limit=` →
   `matching.listMatches` (`apps/api/src/modules/matching/application/matches.js`):
   - `stores.matches.activeForUser` with a cursor (`decodeCursor` / `encodeCursor` in
     `apps/api/src/modules/matching/domain/cursor.js`), asking for one extra row to know if there
     is a next page.
   - `profiles.getCardsFor` for the other people. A match whose other person cannot be shown
     (inactive or banned) is left out.
   - Each item has `matchId`, `conversationId` (the same id), `user` and `createdAt`.
5. **Unmatch:** `UnmatchButton` (`apps/web/src/features/unmatch/UnmatchButton.jsx`) → `useUnmatch`
   → `POST /v1/matches/{id}/unmatch` → `matching.unmatch`:
   - Locks the row (`findForUpdate`) and runs `judgeUnmatch` (`domain/pair.js`): not a member →
     `NOT_FOUND`; anonymised → `NOT_MATCHED`; already unmatched → it returns the same answer.
   - `setUnmatched` and emits **`match.unmatched.v1`** with `unmatchedBy`.
   - Chat `onMatchUnmatched` → `closeConversation` closes the chat and tells the other person.
     Discovery records it, and the pair will never match again (`previouslyUnmatched` in
     `decideMatch`).
6. **Other ways a match ends:** a block (`user.blocked.v1`) or a ban (`user.banned.v1`) are
   handled by matching's consumers. Account deletion anonymises the match (`anonymised_at`)
   ([features 26](26-blocks.md), [28](28-bans-restrictions-appeals.md) and
   [29](29-account-deletion-and-export.md)).

## 6. Data flow with fake examples

`GET /v1/matches?limit=20`. The answer:

```json
{
  "items": [
    {
      "matchId": "m-1…",
      "conversationId": "m-1…",
      "user": { "userId": "u_fake456", "name": "Diya", "view": "full" },
      "createdAt": "2026-12-30T09:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

The `match.new` socket payload is `{ "matchId": "m-1…", "conversationId": "m-1…", "user": { … } }`.

## 7. Tables and Redis keys

`matching.matches` (`user_low`, `user_high`, `created_at`, `unmatched_at`, `anonymised_at`), the
view `matching.active_matches_v`, `chat.conversations` and `notifications.queue` (pending pushes).
Redis: socket.io rooms `user:{id}`.

## 8. External services

Expo push (the match notification). If it is down, the push is retried. The match itself is not
affected.

## 9. Security checks and limits

- Only a member of the match can unmatch it.
- Cards in the list follow the access rule; banned or inactive people are hidden.
- An unmatched pair can never match again.

## 10. What can go wrong

| Problem                  | Code          | User sees                          |
| ------------------------ | ------------- | ---------------------------------- |
| Not your match           | `NOT_FOUND`   | `common.error`                     |
| Match already anonymised | `NOT_MATCHED` | `common.error`                     |
| Other person banned      | —             | The match disappears from the list |

## 11. Tests that cover it

- `apps/api/test/modules/matching/matching.integration.test.js`.
- `apps/web/e2e/` (the two-user flow).

## 12. Summary

1. A match is one row per pair, made under a pair lock.
2. `match.created.v1` opens the chat, sends `match.new` on sockets and pushes the first liker.
3. The Matches list uses a cursor and the card access rule.
4. Unmatch emits `match.unmatched.v1` and closes the chat.
5. An unmatched pair never matches again.
