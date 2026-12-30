# Feature 16 · Chat

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Every match gets a private chat. Messages go over a **WebSocket**, a connection that stays open so
the server can send messages to the phone the moment they arrive. Each message gets a number
(`seq`) inside its conversation, so a phone that was offline can ask "give me everything after
number 41". Messages are scanned for dangerous patterns, and a person who is offline gets a push.

Real-life example: a group of numbered parcels. If you got 1 to 41, you ask the post office for
42 onwards, and nothing is lost or delivered twice.

## 2. Status and flag

**Status: Working.** There is no chat flag. Related settings (code defaults in
`packages/contracts/src/env.js`):

- `RATE_LIMIT_MESSAGES_MINUTE` 60 messages per minute per user.
- `CHAT_MAX_LINKS_PER_MESSAGE` 2, and `CHAT_LINKS_AFTER_MESSAGES` 3 (no links in your first 3
  messages in a chat).
- `CHAT_SCAN` true (the rule scan).
- `PUSH_MESSAGE_BATCH_SECONDS` 30 (at most one message push per chat in 30 seconds).
- `CHAT_RETENTION_DAYS` not set (messages in open chats are kept).
- Read receipts are off until **both** people turn them on.

Games inside chat are [feature 17](17-chat-games.md).

## 3. What the user sees

1. The Chats tab (`ChatsPage`) lists conversations with the last message and unread count.
2. In a chat (`ChatPage`) they type and press "Send". The message shows at once as "sending".
3. When the server confirms, it becomes "sent". When the other phone gets it, "delivered". If
   both people share read receipts, "read".
4. If sending fails, "Retry sending" appears.
5. If the chat ended, they see "This conversation has ended." (or "This account no longer exists.").

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant A as Aarav app
  participant G as Socket gateway
  participant C as chat send
  participant P as Postgres
  participant R as Redis
  participant B as Diya app
  participant N as notifications
  A->>G: message.send {conversationId, clientMsgId, body}
  G->>C: send(input, ctx)
  C->>R: rate limit and is Diya online?
  C->>C: filters (length, links, block)
  C->>P: lock chat, next seq, insert message
  C->>P: outbox message.flagged.v1 if a rule matched
  C->>P: outbox message.created.v1 only if Diya is offline
  C-->>G: ack {seq, createdAt}
  G-->>A: ack
  C->>B: message.new (socket)
  B->>G: message.delivered {seq}
  N->>N: push to Diya if offline (batched)
```

## 5. Full code flow

### Connecting

1. **Web:** the app starts `createRealtime` (`packages/realtime/src/index.js`). It opens a
   socket.io connection with the access token and refreshes the token before it expires
   (`scheduleRefresh` → `auth.refresh`). After each reconnect, `syncMissed` sends the last seq it
   has for each chat.
2. **Server:** `apps/api/src/platform/ws.js` checks the token, joins the room `user:{id}`
   (`userRoom`), and routes events to `chatSocketHandlers`
   (`apps/api/src/modules/chat/adapters/socket/handlers.js`). `onConnect` and `onHeartbeat` call
   `presence.touch`, which sets `chat:presence:{uid}` in Redis for 60 seconds
   (`apps/api/src/modules/chat/adapters/redis/presence.js`).

### Sending

3. **Web:** `ChatPage` → `useSendMessage` (`packages/features-core/src/chat/index.js`) → `send(text)`
   adds an "outgoing" item with a new `clientMsgId`, then `deliver` emits `message.send` and waits
   for the ack. On success the item moves into the message list (`mergeMessages`). On failure it
   is marked `failed`.
4. **Server: `apps/api/src/modules/chat/application/send.js` → `makeSend` → `send`:**
   - At the same time: rate limit `chat:messages:{me}` (60 a minute) and `memberConversation`
     (`apps/api/src/modules/chat/application/conversations.js`). Not found → `NOT_FOUND`. Not yours
     → `NOT_A_MEMBER`. A missing conversation for a valid match is opened here.
   - Closed → `CONVERSATION_CLOSED`.
   - `presence.isOnline(recipient)` starts in the background.
   - Pipeline `chat.messageFilters` (`apps/api/src/modules/chat/application/filters.js`):
     `chat.length` (1 to 1,000 characters), `chat.linkLimiter` (`countLinks` / `linkRule` from
     `packages/domain/src/text-safety.js`) and `chat.blockCheck`. A block is reported as
     `CONVERSATION_CLOSED`, never as a block. A refusal → `MESSAGE_REJECTED` with the reason.
   - In one transaction (`uow.run`): lock the conversation. If this `clientMsgId` was already
     sent, return the old message (so retries are safe). `recordSend` gives the next `seq` and any
     milestones (for example, both people have sent messages) → `conversation.milestone.v1`
     (used by discovery for learning). Insert into `chat.messages`.
   - `scanMessage` (the rules `money_request`, `sextortion`, `minor_age` and `threat` in
     `packages/domain/src/text-safety.js`). For each hit, it emits **`message.flagged.v1`** with
     the last 5 messages as context.
   - Only if the recipient is offline, it emits **`message.created.v1`** (for the push).
   - After the commit: `sockets.emitToUser` sends `message.new` to both people (so the sender's
     other devices update too). It returns the ack `{ clientMsgId, seq, createdAt }`.
5. **Push:** notifications `onMessageCreated`
   (`apps/api/src/modules/notifications/application/consumers.js`): if the recipient became
   active, it stops. Otherwise it sets `notifications:batch:{recipient}:{conversation}` for 30
   seconds. The first message in the window sends a push, and later ones are marked `batched`
   ([feature 25](25-notifications.md)).
6. **Flags:** safety `onMessageFlagged` (`apps/api/src/modules/safety/application/cases.js`)
   stores a row in `safety.chat_flags`. A `priority` rule also opens a report with `via:
chat_scan` (and `urgent` for `minor_age`). Staff see them at `GET /v1/admin/chat-flags` and
   decide with `POST /v1/admin/chat-flags/{id}/decision`. `GET /v1/admin/chat-rules` shows how
   often each rule was right.

### Receiving, receipts and history

7. **Web:** `createRealtime` → `deliver(message)` skips duplicates (`seen`), moves the cursor and
   emits `message.delivered`. When the chat is on screen, `useMarkRead` emits `message.read`.
8. **Server:** `makeSync` (`apps/api/src/modules/chat/application/sync.js`) → `advance('read')` or
   `advance('delivered')` moves `chat.read_cursors`. Only if **both** people share receipts
   (`stores.settings.sharing`) does the other person get `receipt.updated` with the read number.
   Otherwise they only see "delivered".
9. **After being offline:** the socket event `sync` with `{ cursors: [{ conversationId, lastSeq }] }`
   → `sync` returns up to `SYNC_MAX` (500) missed messages and `truncated`.
10. **History:** `GET /v1/conversations/{id}/messages?beforeSeq=&limit=` → `chat.listMessages`
    pages backwards. `GET /v1/conversations` → `listConversations` lists chats.
11. **Settings:** `GET`/`PUT /v1/me/chat-settings` (`shareReadReceipts`).
12. **Export:** `GET /v1/me/conversations/{id}/export` → `makeConversationExport`
    (`apps/api/src/modules/chat/application/conversation-export.js`) returns up to 20,000
    messages of one chat as JSON.

### Closing and cleanup

13. Unmatch, block, ban or deletion call `closeConversation`
    (`apps/api/src/modules/chat/application/conversations.js`). It sets `closed_at`, works out a
    notice per person (`closeNotices` in `apps/api/src/modules/chat/domain/closing.js`) and sends
    `conversation.closed` with a reason.
14. The job `chat.retentionTick` (`31 3 * * *`, `apps/api/src/modules/chat/application/retention.js`)
    deletes the messages of chats closed more than 30 days ago. If `CHAT_RETENTION_DAYS` is set,
    it also deletes old messages in open chats, except for people under a legal hold.

## 6. Data flow with fake examples

Socket `message.send`:

```json
{
  "conversationId": "m-1…",
  "clientMsgId": "8a2e…",
  "kind": "text",
  "body": "Hi Diya! Coffee at the canteen?"
}
```

The ack is `{ "clientMsgId": "8a2e…", "seq": 42, "createdAt": "2026-12-30T10:00:00.000Z" }`.

`message.new` to Diya: `{ "conversationId": "m-1…", "seq": 42, "senderId": "u_fake123", "kind": "text", "body": "Hi Diya! …", "createdAt": "…" }`.

## 7. Tables and Redis keys

- `chat.conversations` (`last_seq`, `closed_at`, `low_sent`, `high_sent`), `chat.messages`
  (`seq`, `client_msg_id`, `body`, `disabled_at`), `chat.read_cursors`, `chat.member_settings`
  and `safety.chat_flags`.
- Redis: `chat:presence:{uid}` (60 s), `platform:rl:chat:messages:{uid}`,
  `notifications:batch:{uid}:{conversationId}` (30 s), and the socket.io adapter channels.

## 8. External services

Expo push, for offline people. If it fails, the push is retried. The chat still works.

## 9. Security checks and limits

- Only the two members can read or send. Every socket event checks this again.
- Blocks are hidden behind "conversation closed".
- Links are limited, and there are none in the first 3 messages.
- 60 messages a minute. The limiter "fails open": if Redis is down, messages still go.
- Scan rules flag money requests, sextortion, minor age and threats for staff.
- Read receipts need both people to agree.

## 10. What can go wrong

| Problem                    | Code                  | User sees                                |
| -------------------------- | --------------------- | ---------------------------------------- |
| Chat ended                 | `CONVERSATION_CLOSED` | "This conversation has ended."           |
| Too long or too many links | `MESSAGE_REJECTED`    | The reason, and "Retry sending"          |
| Too fast                   | `RATE_LIMITED`        | The message fails, then retry            |
| Socket drops               | —                     | It reconnects, then `sync` fills the gap |
| Not your chat              | `NOT_A_MEMBER`        | "This conversation is not available."    |

## 11. Tests that cover it

- `apps/api/test/modules/chat/chat.integration.test.js`, `unit.test.js` and
  `retention-days.integration.test.js`.
- `packages/features-core/test/chat.test.jsx` and `packages/realtime/test/realtime.test.js`.
- `apps/web/e2e/chat.spec.js`.

## 12. Summary

1. Chat runs over a socket, with numbered messages (`seq`) per conversation.
2. `send` checks membership, the rate limit and the filters, then saves the message under a lock.
3. Both people get `message.new`. An offline person gets one batched push.
4. Scan rules emit `message.flagged.v1`, and safety turns serious ones into reports.
5. After reconnecting, `sync` sends everything after the last known seq.
