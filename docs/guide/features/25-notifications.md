# Feature 25 · Notifications (push and staff email)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Vouch sends **push notifications** (the small messages that pop up on a phone's lock screen) for
matches, messages, likes, security notices, club and event news. Each user can turn groups of them
off and set **quiet hours** (a time window with no pushes). Staff also get **alert emails** for
new reports and other urgent things. Push text is always generic, because a lock screen is
public: never a name or a message.

## 2. Status and flag

**Status: Working.** There is no feature flag. Code defaults (`packages/contracts/src/env.js`):
`PUSH_PROVIDER` is `log` (pushes are only written to the log). Production refuses `log`, so it must
be `expo` with the Expo service. Email alerts go out only when `ADMIN_ALERT_EMAIL` is set. Default
preferences (`DEFAULT_PREFS` in `apps/api/src/modules/notifications/application/push.js`): matches,
messages and the likes digest all on, no quiet hours, time zone `Asia/Kolkata`.

## 3. What the user sees

1. On the phone app, after sign-in, the app asks for permission to send notifications and
   registers the device (`usePushRegistration`).
2. When someone matches with them, a push says "It’s a match. Someone you liked likes you too.
   Say hello."
3. New messages show a push only when they are not in the app (see
   [feature 16](16-chat.md)).
4. Once a day, people with unanswered likes get one "likes digest" push with a count, never who.
5. In Settings (`NotificationSettings`), they can turn matches, messages and the digest on or off
   and set quiet hours and a time zone.
6. Security notices (a new sign-in, a warning) always arrive, even in quiet hours.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant O as Other module (event)
  participant N as notifications consumer
  participant P as Postgres
  participant Q as Queue (external)
  participant E as Expo push service
  participant D as Phone
  O->>N: match.created.v1
  N->>P: read prefs, check quiet hours
  N->>P: insert delivery (queued or suppressed)
  N->>Q: notifications.sendPush
  Q->>P: read delivery, push tokens
  Q->>E: send rendered template
  E-->>D: lock-screen push
  E-->>Q: tickets
  Q->>Q: later, notifications.checkReceipts
```

## 5. Full code flow

1. **Register a device:** the app calls `POST /v1/devices` → `identity.registerDevice`
   (`apps/api/src/modules/identity/application/devices.js`). It is a sensitive route (the session
   is checked live). It saves the Expo push token on the session's device row
   (`identity.devices`). Client hook: `usePushRegistration` in
   `packages/features-core/src/push/index.js`.
2. **An event arrives:** `apps/api/src/modules/notifications/manifest.js` subscribes to many
   events. For example `match.created.v1` → `onMatchCreated`, `message.created.v1` →
   `onMessageCreated`, `radar.like_received.v1` → `onRadarLikeReceived`, `user.signed_in.v1` →
   `onUserSignedIn`, `user.warned.v1` → `onUserWarned`, plus club events. Handlers are in
   `apps/api/src/modules/notifications/application/consumers.js`. Other modules can also call
   `notifications.queue` directly (events do this with template `events.notice`).
3. **Queue:** `queue` (`push.js`):
   - Looks up the template in `V1_TEMPLATES`
     (`apps/api/src/modules/notifications/domain/templates.js`). Each template names the
     preference that turns it off, or `null` for security notices.
   - `prefsView` reads the person's preferences. `inQuietHours`
     (`apps/api/src/modules/notifications/domain/quiet-hours.js`) checks the time in their time
     zone.
   - Inserts a row in `notifications.deliveries` with status `queued` or `suppressed` (reason
     `preference`, `quiet_hours` or `batched`). The `dedupeKey` makes a repeated event a no-op.
   - If queued, adds the job `notifications.sendPush` on the `external` queue.
4. **Send:** `send` (`push.js`):
   - Reads the delivery. If a block happened between the two people since then (Redis
     `notifications:cancel:{a}:{b}`, set by `cancelBetween` from `onUserBlocked` for 1 hour), it is
     cancelled.
   - `identity.pushTokensOf` gets the person's devices. None → `failed` with `no_device`.
   - `definition.render` builds the title, body and `data` (only ids the app already knows).
   - `push.send` → `apps/api/src/modules/notifications/adapters/push/expo.js` posts to
     `https://exp.host/--/api/v2/push/send`. In development `log.js` only logs.
   - Tokens reported as `DeviceNotRegistered` are removed. Ticket ids are kept in Redis
     `notifications:ticket:{id}` for 24 hours, and `notifications.checkReceipts` runs 15 minutes
     later to remove more dead tokens.
5. **Preferences:** `GET` / `PUT /v1/me/notification-prefs` → `notifications.getPrefs` /
   `notifications.putPrefs` (`apps/api/src/modules/notifications/application/prefs.js`). An
   unknown time zone → `VALIDATION_FAILED` "Unknown time zone.". Web: `useNotificationPrefs` and
   `useUpdateNotificationPrefs` in `packages/features-core/src/settings/index.js`.
6. **Daily jobs:** `notifications.likesDigest` at `53 12 * * *` (one `likes.digest` push per person
   with unanswered likes, from `matching.pendingLikes`) and `notifications.retentionTick` at
   `13 4 * * *` (deletes delivery rows older than 90 days).
7. **Staff email:** `onReportCreated`, `onReportSlaAlert`, `onVerificationRequested` and
   `onGossipThreat` send emails through `apps/api/src/modules/notifications/adapters/email/alerts.js`
   (Resend, `https://api.resend.com/emails`) to `ADMIN_ALERT_EMAIL`. They contain ids and reasons
   only.
8. **Deletion:** `user.deleted.v1` → `onUserDeleted` → `erasure.eraseUser` removes the person's
   notification data.

The 17 templates: `match.new`, `match.radar`, `radar.like`, `message.new`, `game.nudge`,
`likes.digest`, `security.new_sign_in`, `graduation.reminder`, `safety.warning`,
`profile.cover_missing`, `verification.request`, `club.access_decided`, `club.grant_expiring`,
`club.post_moderated`, `club.handover_decided`, `club.new_post` and `events.notice`.

## 6. Data flow with fake examples

`PUT /v1/me/notification-prefs`:

```json
{
  "pushMatches": true,
  "pushMessages": true,
  "pushLikesDigest": false,
  "quietHours": { "startMinute": 1380, "endMinute": 420 },
  "timezone": "Asia/Kolkata"
}
```

(1380 minutes = 23:00, 420 = 07:00.) What Expo receives for a match:

```json
{
  "to": "ExponentPushToken[fake-token]",
  "title": "It’s a match",
  "body": "Someone you liked likes you too. Say hello.",
  "data": { "type": "match.new", "matchId": "m-1…", "conversationId": "m-1…" }
}
```

## 7. Tables and Redis keys

`notifications.prefs`, `notifications.deliveries` (no message bodies are stored) and
`identity.devices` (push tokens). Redis: `notifications:cancel:{a}:{b}` and
`notifications:ticket:{id}`.

## 8. External services

Expo Push Service (`exp.host`) for phones, and Resend for staff emails. Both are optional in
development.

## 9. Security checks and limits

- Push text never has names, message text or anything personal.
- `data` holds only ids the app already knows, never internal user ids.
- A block cancels pending pushes between the two people.
- Security notices cannot be turned off or delayed.
- Dead tokens are removed automatically.
- Staff emails contain ids and reasons only.

## 10. What can go wrong

| Problem              | What happens                          | User sees                               |
| -------------------- | ------------------------------------- | --------------------------------------- |
| No device registered | Delivery `failed` (`no_device`)       | Nothing                                 |
| Quiet hours          | Delivery `suppressed`                 | No push. The in-app badge still updates |
| Expo down            | The job retries, then `failed`        | A late push or none                     |
| Phone app removed    | Token removed after the receipt check | Nothing                                 |
| Bad time zone        | `VALIDATION_FAILED`                   | "Unknown time zone."                    |

## 11. Tests that cover it

- `apps/api/test/modules/notifications/push.test.js` and `unit.test.js`.
- Template use is also tested by the feature tests that send them, for example
  `apps/api/test/modules/radar/like-push.integration.test.js`.

## 12. Summary

1. Events from other modules become push deliveries.
2. Preferences and quiet hours can suppress them, except security notices.
3. A job sends them through Expo and cleans dead tokens.
4. Push text is generic, because lock screens are public.
5. Staff get alert emails through Resend, with ids only.
