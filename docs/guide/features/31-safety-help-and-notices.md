# Feature 31 · Safety help, in-chat tips and safety notices

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

These are the small safety helpers around the app. A **victim help page** explains what to do
when someone threatens or blackmails you, and lets you download a chat as evidence. **In-chat
tips** appear under risky messages, for example ones about money. **Safety notices** at the top
of the app show warnings from moderators and requests to re-check your face.

## 2. Status and flag

**Status: Working.** No flag. The help page works signed in or signed out. The tips run only on
the device. The constants are in `packages/domain/src/index.js` (`VICTIM_HELP`: helpline `1930`,
portal `https://cybercrime.gov.in`).

## 3. What the user sees

1. **Help page** (`/safety/help`): "Being threatened or blackmailed?" with steps: do not pay, do
   not delete, save evidence, block and report. There are buttons to call 1930, open the cyber
   crime portal and email support, and a switch between English and Hindi.
2. With a chat link (`/safety/help?c=…`) there is a "Download this chat" button. Signed in without
   one, they can pick one of their chats.
3. After reporting someone for the worst categories, the report dialog offers this page.
4. **In chat:** under a message from the other person that talks about money, moving to another
   app or photos, a small tip appears, for example "Never send money to someone you met here,
   even if the story sounds urgent.".
5. **Safety notices** (`SafetyNotices`): a banner with each unread warning and an "I understand"
   button, and a link when a face re-check is requested.
6. **Mobile only:** a screenshot warning ("Screenshots of chats and profiles break trust…").

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant D as domain (on device)
  participant A as API chat
  participant P as Postgres
  U->>D: chatSafetyTip(message text)
  D-->>U: tip key or null (nothing is sent)
  U->>U: open /safety/help?c=conversationId
  U->>A: GET /v1/me/conversations/{id}/export
  A->>P: check membership, read messages
  A-->>U: conversation as data
  U->>U: conversationAsText, save file locally
```

## 5. Full code flow

1. **Route:** `apps/web/src/app/App.jsx` maps `/safety/help` to `VictimHelpPage` (loaded lazily from
   `apps/web/src/app/lazy-pages.jsx`). On mobile it is `apps/mobile/src/routes/safety-help.jsx`.
2. **Help page:** `apps/web/src/pages/safety-help/VictimHelpPage.jsx` reads `VICTIM_HELP`, the
   support email from `useConfig` ([feature 36](36-app-config.md)) and the texts `help.*` from
   `packages/i18n/src/en.js`. It shows `DownloadChat` for the chosen chat.
3. **Download a chat:** `apps/web/src/entities/conversation-export/DownloadChat.jsx` →
   `useConversationExport` (`packages/features-core/src/safety/index.js`) →
   `GET /v1/me/conversations/{id}/export` → `chat.exportConversation`
   (`apps/api/src/modules/chat/application/conversation-export.js`). It checks the conversation
   exists (`NOT_FOUND`) and that the caller is a member (`NOT_A_MEMBER`). It works even after an
   unmatch, block or ban. Messages removed by moderation are left out, and the other person
   appears only by first name. `conversationAsText` turns it into a text file on the device. It is
   never uploaded anywhere.
4. **In-chat tips:** `apps/web/src/widgets/conversation/ConversationView.jsx` calls
   `chatSafetyTip(text)` (`packages/domain/src/index.js`) for each message from the other person.
   It uses simple word lists (`TIP_MONEY`, `TIP_ASK` and others) and returns
   `safety.chatTip.money`, `safety.chatTip.offPlatform`, `safety.chatTip.photos` or `null`.
5. **Card safety:** `apps/web/src/features/card-safety/CardSafetyActions.jsx` holds Report and
   Block ([features 26](26-blocks.md) and [27](27-reports-and-warnings.md)) and links to the help
   page (`helpHref`).
6. **Safety notices:** `apps/web/src/features/safety-notices/SafetyNotices.jsx` uses `useWarnings`
   (`GET /v1/me/warnings`, then `POST /v1/me/warnings/{id}/ack`) and `useVerificationRequest`
   (a face re-check request, [feature 35](35-admin-verification-queues.md)).
7. **Screenshot warning:** `apps/mobile/src/shared/ui/ScreenshotWarning.jsx` shows
   `safety.screenshot.warning`.

## 6. Data flow with fake examples

`chatSafetyTip("can you send 500 rupees on upi")` → `"safety.chatTip.money"`. Nothing leaves the
phone.

The export answer (shortened):

```json
{
  "conversationId": "m-2…",
  "exportedAt": "2027-01-04T10:00:00.000Z",
  "otherName": "Diya",
  "messages": [
    { "from": "them", "body": "See you at the library", "createdAt": "2027-01-03T09:00:00.000Z" },
    { "from": "me", "body": "Sure, 5 pm", "createdAt": "2027-01-03T09:01:00.000Z" }
  ]
}
```

`conversationAsText` turns it into lines like `[2027-01-03T09:00:00.000Z] Diya: See you at the
library`.

## 7. Tables and Redis keys

Only reads: `chat.conversations` and `chat.messages` for the export, and `safety.warnings` for
notices. Nothing is stored by the tips or the help page.

## 8. External services

None. The help page only links to the public cyber crime portal and the phone helpline.

## 9. Security checks and limits

- Tips run only on the device, and nothing about the message is sent.
- Only a member of a conversation can export it, and moderated messages are left out.
- The export stays on the device. Vouch never uploads it.
- The help page works signed out, so a person who was blocked or banned can still use it.

## 10. What can go wrong

| Problem                    | Code           | User sees                                |
| -------------------------- | -------------- | ---------------------------------------- |
| Not your chat              | `NOT_A_MEMBER` | "You are not part of this conversation." |
| Chat not found             | `NOT_FOUND`    | The download fails                       |
| No support email in config | —              | The email button is hidden               |

## 11. Tests that cover it

- `packages/domain/test/domain.test.js` (`chatSafetyTip`).
- `apps/api/test/modules/phase15a/safety-cases.integration.test.js` (conversation export).
- `apps/web/e2e/path2.spec.js` (opens `/safety/help`).

## 12. Summary

1. A help page explains what to do when threatened, in English and Hindi.
2. A chat can be downloaded as evidence and kept on the device.
3. On-device tips warn about money, other apps and photos.
4. Safety notices show warnings and face re-check requests.
5. The help page works even when signed out.
