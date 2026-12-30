# How everything works together: Aarav's journey

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page follows one new student, **Aarav**, from the landing page to deleting his account.
At each stage it shows which modules, tables, events and outside services do the work, and
links to the feature page that explains every step in detail.

Aarav and Diya are fake people. Every id, email and value here is a made-up example.

A quick reminder of three words used below:

- A **module** is one part of the server with its own tables, for example `identity` or `chat`.
- An **event** is a message one module saves in the outbox to tell others "this happened", for
  example `match.created.v1`. See [feature 37](features/37-background-jobs.md).
- A **socket** is a live connection that lets the server push a message to the app at once.

## The whole journey in one picture

```mermaid
flowchart TB
  subgraph S1["1 · Landing and sign-up"]
    L[Landing page] --> SI[Web sign-in]
    SI -->|POST /v1/auth/otp| ID1[identity]
    ID1 -->|code email| RS1[(Resend)]
    SI -->|POST /v1/auth/verify| ID2[identity]
    ID2 -->|user.created.v1| PR1[profiles]
  end
  subgraph S2["2 · Profile and photos"]
    ON[Onboarding screens] -->|PATCH /v1/me/profile| PR2[profiles]
    ON -->|POST /v1/media/uploads| ME[media]
    ME -->|storage| ST[(R2 or Supabase)]
    ME -->|photo.approved.v1| PR2
    ON -->|POST /v1/me/onboarding/complete| PR3[profiles]
    PR3 -->|profile.onboarded.v1| DI1[discovery]
  end
  subgraph S3["3 · Shown to others and match"]
    DI1 -->|discovery.buildDeck job| DK[(Redis decks)]
    DK -->|GET /v1/deck| DIYA[Diya sees Aarav]
    DIYA -->|POST /v1/swipes| MA[matching]
    MA -->|match.created.v1| CH1[chat]
    MA -->|match.created.v1| NO1[notifications]
  end
  subgraph S4["4 · Chat and notification"]
    CH1 --> CV[Conversation opens]
    CV -->|socket message.send| CH2[chat]
    CH2 -->|socket message.new| APP[Both apps]
    CH2 -->|message.created.v1 if offline| NO2[notifications]
    NO1 --> EX[(Expo push)]
    NO2 --> EX
  end
  subgraph S5["5 · Report and delete"]
    APP -->|POST /v1/reports| SA[safety]
    SA -->|report.created.v1| NO3[notifications and discovery]
    APP -->|DELETE /v1/me| ID3[identity]
    ID3 -->|user.deleted.v1| ALL[12 modules erase data]
  end
  S1 --> S2 --> S3 --> S4 --> S5
```

The stages below explain each box.

## Stage 1 · Landing page and sign-up

Aarav hears about Vouch from a friend and opens the landing page on his laptop.

| Step | What happens                                                                                                                                                                                                                                               | Where                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1    | The static landing page loads. It has no scripts and makes no API calls.                                                                                                                                                                                   | `apps/landing/index.html`, [feature 33](features/33-landing-page.md)                                         |
| 2    | He clicks "Open Vouch" and lands on `/sign-in` in the web app.                                                                                                                                                                                             | `{WEB_URL}/sign-in`                                                                                          |
| 3    | The app calls `GET /v1/config` to learn which features are on and which colleges exist.                                                                                                                                                                    | `configRoute`, [feature 36](features/36-app-config.md)                                                       |
| 4    | He types `aarav@mail.example.edu` and passes the Turnstile check. The API checks that the domain belongs to a college and sends a 6-digit code.                                                                                                            | `POST /v1/auth/otp`, identity, Turnstile, Resend, [feature 01](features/01-sign-up-college-email.md)         |
| 5    | He types the code. Because the email has no account yet, a form asks for his birth date, graduation year and a tick for the privacy notice. He presses Continue. The API creates his account, saves the consent, signs him in and emits `user.created.v1`. | `POST /v1/auth/verify`, `identity.users`, `identity.consents`, `identity.auth_sessions`                      |
| 6    | The profiles module consumes `user.created.v1` and makes an empty profile.                                                                                                                                                                                 | profiles, `profiles.profiles`                                                                                |
| 7    | Later, if the privacy notice changes, the app shell asks him to accept the new version before he goes on.                                                                                                                                                  | `NoticeConsentGate`, `POST /v1/me/consents/notice`, [feature 06](features/06-consents-and-privacy-notice.md) |

**Tokens:** he now holds a short **access token** (sent with every request) and a long **refresh
token** in a secure cookie. See [feature 04](features/04-sign-in-and-sessions.md) and
[05-security-and-privacy.md](05-security-and-privacy.md).

**Tables:** `platform.colleges` (read), `identity.users`, `identity.auth_sessions`,
`identity.consents`, `platform.outbox` and `profiles.profiles`. The code itself is not stored in a
table: only its hash is kept in Redis under `identity:otp:{emailHmac}` for 10 minutes.

## Stage 2 · Making a profile

| Step | What happens                                                                                                           | Where                                                                                                                      |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1    | Onboarding asks for his name, birthday, gender and who he wants to meet.                                               | `PATCH /v1/me/profile`, [feature 08](features/08-onboarding.md)                                                            |
| 2    | He adds prompts and interests. Text is checked by text rules.                                                          | `PUT /v1/me/profile/sections/{type}`, [feature 09](features/09-profiles.md)                                                |
| 3    | He uploads two photos. Each is stored, then a `media.processImage` job resizes it and checks it for nudity and a face. | `POST /v1/media/uploads`, `media.uploads`, R2 or Supabase, Rekognition, [feature 10](features/10-photos-and-moderation.md) |
| 4    | Each good photo emits `photo.approved.v1`. Profiles, discovery, clubs and events consume it.                           | `profiles.photos`                                                                                                          |
| 5    | He presses "Finish". The API checks the requirements and emits `profile.onboarded.v1`.                                 | `POST /v1/me/onboarding/complete`                                                                                          |
| 6    | Discovery consumes it and queues `discovery.buildDeck` on the `fast` queue to build his first deck.                    | discovery, Redis, [feature 12](features/12-discovery-and-recommendations.md)                                               |

**Not shown yet:** until his profile is active, other people do not see him. See
[feature 11](features/11-profile-privacy.md) for who can see what.

## Stage 3 · Being shown to others and matching

Diya, a student at the same college, opens the app the next morning.

| Step | What happens                                                                                                                                             | Where                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1    | Her app calls `GET /v1/deck`. Aarav is in her deck because he fits her preferences, is in her discovery cluster, and has no block with her.              | discovery, `profiles.profiles` (read), Redis decks, [feature 12](features/12-discovery-and-recommendations.md) |
| 2    | Serving the deck emits `deck.served.v1` (statistics only).                                                                                               | discovery                                                                                                      |
| 3    | She likes Aarav: `POST /v1/swipes` with `direction: like`. Matching saves the swipe and emits `swipe.recorded.v1`.                                       | matching, `matching.swipes`, [feature 14](features/14-swipes-and-likes.md)                                     |
| 4    | Later Aarav sees Diya in his deck and likes her too. Matching finds the earlier like and writes the match **and** `match.created.v1` in one transaction. | `matching.matches`, [feature 15](features/15-matches.md)                                                       |
| 5    | Five modules consume `match.created.v1`: chat, discovery, notifications, profiles and search.                                                            | [feature 37](features/37-background-jobs.md)                                                                   |

## Stage 4 · Chatting and getting a notification

| Step | What happens                                                                                                                                    | Where                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1    | Chat consumes `match.created.v1` and opens a conversation.                                                                                      | chat, `chat.conversations`                                                                  |
| 2    | Notifications sends Diya (the first liker) a push: "You have a new match".                                                                      | notifications, `notifications.deliveries`, Expo, [feature 25](features/25-notifications.md) |
| 3    | Aarav writes "Hi! Library at 5?". His app sends it over the socket. Chat saves it with the next `seq` number.                                   | `chat.messages`, `apps/api/src/platform/ws.js`, [feature 16](features/16-chat.md)           |
| 4    | Chat sends `message.new` to both people's sockets at once.                                                                                      | room `user:{id}`                                                                            |
| 5    | Diya's phone is locked, so she is offline. Chat also emits `message.created.v1`, and notifications sends her a push (without the message text). | Redis `chat:presence:{uid}`, Expo                                                           |
| 6    | She opens the app, reads it, and her read cursor moves.                                                                                         | `chat.read_cursors`                                                                         |

## Stage 5 · Reporting someone

A week later a different person, "Kabir", sends Aarav rude messages.

| Step | What happens                                                                                                                           | Where                                                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Aarav taps Report on the chat and picks "harassment". The report saves an evidence snapshot of the last messages.                      | `POST /v1/reports`, safety, `safety.reports`, [feature 27](features/27-reports-and-warnings.md)                                                    |
| 2    | Safety emits `report.created.v1`. Discovery hides Kabir from Aarav, and notifications emails staff (Resend) when the priority is high. | discovery, notifications                                                                                                                           |
| 3    | Aarav also blocks Kabir. The chat closes for both, and they never see each other again.                                                | `POST /v1/blocks`, `user.blocked.v1`, [feature 26](features/26-blocks.md)                                                                          |
| 4    | A moderator opens the report in the admin console and warns Kabir. Kabir sees a safety notice.                                         | `POST /v1/admin/reports/{id}/actions`, `user.warned.v1`, [features 27](features/27-reports-and-warnings.md) and [34](features/34-admin-console.md) |

## Stage 6 · Deleting the account

After graduating, Aarav decides to leave.

| Step | What happens                                                                                                                                                                          | Where                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1    | In Settings he first downloads his data.                                                                                                                                              | `GET /v1/me/export`, `collectPersonalData`, [feature 29](features/29-account-deletion-and-export.md) |
| 2    | He presses "Delete account" and confirms. The API marks him deleted, revokes his sessions and keeps his contact details sealed for the legal period.                                  | `DELETE /v1/me`, `identity.users`, `identity.auth_sessions`, `identity.retained_contacts`            |
| 3    | It emits `user.deleted.v1`. Twelve modules consume it and erase his data: chat, clubs, discovery, events, gossip, matching, media, notifications, profiles, radar, safety and search. | [feature 37](features/37-background-jobs.md)                                                         |
| 4    | Each consumer marks its part done in `platform.deletion_tasks`.                                                                                                                       | `apps/api/src/platform/events/consume.js`                                                            |
| 5    | Staff can see deletions not finished within a day, and the nightly consistency check confirms no table still holds his data.                                                          | `GET /v1/admin/deletions/overdue`, `platform.consistency-check`                                      |
| 6    | The chat consumer closed every conversation he had. Diya is told the chat ended because the account was `deleted`, and his messages are erased.                                       | `apps/api/src/modules/chat/application/consumers.js`                                                 |

If there had been a legal hold on his account (for example an open police request), the API would
emit `user.erasure_deferred.v1` instead, and erase later ([feature 30](features/30-grievances-and-lawful-requests.md)).

## Who did the work: a summary

| Stage     | Modules                                 | Main tables                                                     | Events                                                    | Outside services            |
| --------- | --------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------- | --------------------------- |
| 1 Sign-up | identity, profiles                      | `identity.users`, `identity.auth_sessions`, `profiles.profiles` | `user.created.v1`, `user.signed_in.v1`                    | Turnstile, Resend           |
| 2 Profile | profiles, media, discovery              | `profiles.photos`, `media.uploads`                              | `photo.approved.v1`, `profile.onboarded.v1`               | R2 or Supabase, Rekognition |
| 3 Match   | discovery, matching                     | `matching.swipes`, `matching.matches`                           | `deck.served.v1`, `swipe.recorded.v1`, `match.created.v1` | none                        |
| 4 Chat    | chat, notifications                     | `chat.conversations`, `chat.messages`                           | `message.created.v1`                                      | Expo push                   |
| 5 Report  | safety, discovery, notifications, admin | `safety.reports`, `safety.warnings`                             | `report.created.v1`, `user.blocked.v1`, `user.warned.v1`  | Resend                      |
| 6 Delete  | identity and 12 consumers               | `platform.deletion_tasks`                                       | `user.deleted.v1`                                         | storage deletes             |

## Where to go next

- The technical words are in [07-glossary.md](07-glossary.md).
- How tokens, encryption and limits keep this journey safe: [05-security-and-privacy.md](05-security-and-privacy.md).
- How to run all of this on your own computer: [06-run-and-debug.md](06-run-and-debug.md).
