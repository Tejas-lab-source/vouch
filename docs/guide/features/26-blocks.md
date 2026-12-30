# Feature 26 · Blocks

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A **block** makes two people invisible to each other everywhere in Vouch: the deck, matches,
chat, radar, search, gossip and events. If they were matched, the match and the chat end at
once. The blocked person is never told. You can see and undo your own blocks in Settings.

## 2. Status and flag

**Status: Working.** There is no flag. A block also **fails closed**: if Redis is down, the block
is refused with `TEMPORARILY_UNAVAILABLE` instead of being saved half-way.

## 3. What the user sees

1. On a profile card or in a chat, they open the safety menu (`CardSafetyActions`) and tap
   "Block". Reporting is offered next to it ([feature 27](27-reports-and-warnings.md)).
2. The person disappears at once. An open chat closes.
3. In Settings → Blocked users (`BlockedUsers`), they see the list with names (or no name if the
   profile is not visible to them any more) and can unblock. An unblock does **not** bring back
   the old match or chat.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant A as API safety
  participant P as Postgres
  participant R as Redis block sets
  participant M as matching
  participant C as chat
  participant N as notifications
  U->>A: POST /v1/blocks {targetId}
  A->>P: insert block (transaction)
  A->>R: add to both block sets (before commit)
  A->>P: outbox user.blocked.v1
  A-->>U: {blocked: true}
  P-->>M: user.blocked.v1 → end match
  P-->>C: user.blocked.v1 → close chat, socket update
  P-->>N: user.blocked.v1 → cancel pending pushes
```

## 5. Full code flow

1. **Click Block:** `apps/web/src/features/card-safety/CardSafetyActions.jsx` calls `useBlock`
   (`packages/features-core/src/safety/index.js`) → `POST /v1/blocks` with the other person's
   **public id** (the id that apps see, never the internal one).
2. **API:** `safety.block` in `apps/api/src/modules/safety/application/blocks.js`:
   - `identity.getUsersByPublicIds` finds the target. Missing or deleted → `NOT_FOUND`.
   - `canBlock` (`apps/api/src/modules/safety/domain/block.js`) refuses blocking yourself
     (`VALIDATION_FAILED`, "You cannot block yourself.").
   - In one transaction: `stores.blocks.insert` into `safety.blocks`, then
     `blockCache.add` updates the Redis sets `safety:blocked:{userId}` for both people **before**
     commit, so the block holds the moment the call returns. If Redis fails →
     `TEMPORARILY_UNAVAILABLE`, and `blockCache.forget` cleans up.
   - A new block emits **`user.blocked.v1`**. A repeat block is a no-op.
3. **Every read path asks the block policy:** `blockPolicy.isBlocked` and
   `blockPolicy.blockedAmong` check Redis first (`blockedSet`), then Postgres (`warm`). The deck,
   radar, search, gossip, events and clubs all use it.
4. **Consumers of `user.blocked.v1`:**
   - matching `apps/api/src/modules/matching/application/consumers.js`: ends an active match
     (`unmatchedBy: null`).
   - chat `apps/api/src/modules/chat/application/consumers.js`: closes the conversation at once.
   - discovery `apps/api/src/modules/discovery/application/consumers.js` → `onUserBlocked`: neither
     appears in the other's deck.
   - notifications → `onUserBlocked` → `cancelBetween`: pushes still queued between them are
     cancelled ([feature 25](25-notifications.md)).
5. **List:** `GET /v1/me/blocks` → `safety.listMyBlocks` returns public ids, a name from
   `profiles.namesOf` (or `null`) and the time.
6. **Unblock:** `DELETE /v1/blocks/{userId}` → `safety.unblockMine`. It needs a live session
   (`identity.requireLiveSession`), removes only the caller's own block (a block the other person
   made stays) and clears the Redis sets. Client: `useUnblock` in
   `packages/features-core/src/settings/index.js`.
7. **Staff unblock:** `POST /v1/admin/users/{userId}/unblock` → `safety.unblock` (admin only)
   writes `block.remove` to the audit log in the same transaction. **Mismatch:** there is no
   button for it in the admin app (see [08-known-issues.md](../08-known-issues.md)).
8. **Deletion:** `user.deleted.v1` → safety `eraseUser` removes the person's blocks.

## 6. Data flow with fake examples

```http
POST /v1/blocks
{ "targetId": "p-9f…" }
```

Answer: `{ "blocked": true }`. `GET /v1/me/blocks`:

```json
{ "items": [{ "userId": "p-9f…", "name": "Rohan", "blockedAt": "2027-01-04T10:00:00.000Z" }] }
```

## 7. Tables and Redis keys

`safety.blocks` (blocker, blocked, time) and `admin.audit_log` for staff unblocks. Redis:
`safety:blocked:{userId}` (everyone that person blocked or was blocked by), and
`notifications:cancel:{a}:{b}`.

## 8. External services

None.

## 9. Security checks and limits

- A block works in both directions and on every screen.
- It fails closed if Redis cannot be updated.
- The blocked person is never told.
- Unblocking needs a live session and does not restore matches or chats.
- Staff unblocks are audited.

## 10. What can go wrong

| Problem                | Code                      | User sees                    |
| ---------------------- | ------------------------- | ---------------------------- |
| Person not found       | `NOT_FOUND`               | "Not found"                  |
| Blocking yourself      | `VALIDATION_FAILED`       | "You cannot block yourself." |
| Redis down             | `TEMPORARILY_UNAVAILABLE` | "Try again in a moment"      |
| Old session on unblock | `UNAUTHENTICATED`         | Sign in again                |

## 11. Tests that cover it

- `apps/api/test/modules/phase10/safety.integration.test.js` and
  `apps/api/test/modules/phase10/notifications.integration.test.js`.
- `apps/api/test/modules/matching/matching.integration.test.js`,
  `apps/api/test/modules/discovery/deck.integration.test.js` and
  `apps/api/test/modules/phase14/privacy.integration.test.js`.
- `apps/web/e2e/chat.spec.js`.

## 12. Summary

1. A block hides two people from each other everywhere.
2. Postgres and Redis are updated together, and it fails closed.
3. `user.blocked.v1` ends the match, closes the chat and cancels pushes.
4. Users can list and undo their own blocks with a live session.
5. Staff unblock is audited but has no admin screen yet.
