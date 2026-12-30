# Known issues, unfinished parts and doc mismatches

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page only **lists** what was found while reading the code for this guide. Nothing here was
fixed: the guide is documentation only. Each item says where to look, so it can be checked.

Labels:

- **Unfinished**: built in the API, but no screen uses it, or a later part is still pending.
- **Mismatch**: the code and another document, setting file or comment disagree. The guide always
  follows the code.
- **Weak point**: works as built, but is a risk to keep in mind.
- **Not confirmed**: depends on production settings that cannot be seen from the code.

## 1. Unfinished parts

| #   | What                                                                                                                                                                                                                                                               | Where                                                                    | Effect                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| U1  | Staff unblock has no button. `POST /v1/admin/users/{userId}/unblock` and `adminUnblock` in `packages/api-client` exist, but no screen in `apps/admin/src` calls it.                                                                                                | `safety.unblock`, [feature 26](features/26-blocks.md)                    | Staff can only unblock through the API directly.                          |
| U2  | Campus change requests have no admin screen. `GET /v1/admin/campus-requests` and its decision route exist.                                                                                                                                                         | [feature 07](features/07-campus.md)                                      | Requests can only be decided through the API.                             |
| U3  | `createIdCardUploads` (`POST /v1/verification/id-card/uploads`, ID card plus selfie) has no web or mobile caller.                                                                                                                                                  | [feature 03](features/03-id-card-verification.md)                        | An older entry point kept only in the API.                                |
| U4  | Radar 2.0 screens (Phase 29F) are still "pending" in `docs/PROGRESS.md`. The backend is built.                                                                                                                                                                     | [feature 23](features/23-radar.md)                                       | Parts of the mobile Radar client may not match the backend yet.           |
| U5  | Language: Hindi is offered only on the victim help pages. `loadHindi` has no caller in the apps.                                                                                                                                                                   | [feature 32](features/32-appearance-and-language.md)                     | The rest of the app is English only.                                      |
| U6  | Many events have no subscriber: `chat.game_started.v1`, `chat.game_ended.v1`, `club.grant_ended.v1`, every `event.*` event, `host.approved.v1`, the `gossip.post_*` events (except `threat_blocked`), `search.discoverability_changed.v1` and `appeal.decided.v1`. | module `manifest.js` files, [feature 37](features/37-background-jobs.md) | They are saved and kept 7 days, but nothing reacts. Ready for future use. |

## 2. Mismatches between code and other files

| #   | What                            | Code says                                                                 | Other file says                                                                                           |
| --- | ------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| M1  | `FACE_DAILY_CAP`                | default 200 (`packages/contracts/src/env.js`)                             | `docs/PROGRESS.md` recommends 100 for Render. The comment in `render.free.yaml` says "first: 200".        |
| M2  | `RECS_TRACKING_ENABLED`         | default `true`                                                            | `render.free.yaml` sets `'false'`.                                                                        |
| M3  | OpenAI as a service             | `TEXT_MODERATION_PROVIDER=openai` is a real option for Gossip text checks | Older docs do not list OpenAI as an outside service. ([02-tech-and-services.md](02-tech-and-services.md)) |
| M4  | Which hosting blueprint is used | `render.yaml` (paid) and `render.free.yaml` (free) both exist             | The docs describe the free start. The code cannot say which one production uses (Not confirmed).          |

## 3. Weak points

| #   | What                                                                                                                                                                                                                                                                                        | Where                                                                                                | Why it matters                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | On Supabase Storage the main bucket is public, so any object can be read by someone who knows its key. Keys use random ids, and verification images are sealed and kept in the private bucket.                                                                                              | `docs/infrastructure.md`, [03-database.md](03-database.md)                                           | Profile photo keys must stay secret. Hidden photos depend on the move to the private prefix ([feature 11](features/11-profile-privacy.md)). |
| W2  | There is no lifecycle rule on Supabase Storage for `uploads/raw/`, so abandoned raw uploads are not removed by the storage service.                                                                                                                                                         | `docs/infrastructure.md`, [feature 10](features/10-photos-and-moderation.md)                         | Storage can slowly fill with unused raw files.                                                                                              |
| W3  | Most use-case rate limits fail **open** when Redis is down (allowed and logged). Only the sensitive ones fail closed: email and phone codes, phone sign-up, face checks, graduation checks, security actions, admin login and the interaction tracker (files that pass `failClosed: true`). | `createRateLimiter` in `apps/api/src/platform/rate-limit.js`                                         | During a Redis outage, limits like chat messages per minute are not enforced.                                                               |
| W4  | Radar and Search need extra secrets before they can be switched on (`RADAR_ZONE_SECRET`, `RADAR_ANGLE_SECRET`, and the search HMAC keys).                                                                                                                                                   | `packages/contracts/src/env.js`, [features 23](features/23-radar.md) and [24](features/24-search.md) | Turning the flag on without the secrets does not start the feature.                                                                         |
| W5  | Without `PII_ENCRYPTION_KEY`, a development key is used. The env check requires it in production only.                                                                                                                                                                                      | `createPiiCrypto` in `apps/api/src/platform/pii-crypto.js`                                           | A staging server run without `NODE_ENV=production` would use the shared development key.                                                    |
| W6  | `CHAT_RETENTION_DAYS` is unset by default, so messages in open chats are kept forever.                                                                                                                                                                                                      | `packages/contracts/src/env.js`                                                                      | An owner and lawyer decision is still open (see `docs/ops/database.md`).                                                                    |
| W7  | `CORS_ORIGINS` is empty by default. Web and admin apps on their own origins cannot call the API until it is set.                                                                                                                                                                            | `packages/contracts/src/env.js`                                                                      | A common cause of "network error" after a new deploy.                                                                                       |

## 4. Things that could not be confirmed

These depend on production, which is not visible from the code:

- The real value of every feature flag. The guide gives the **code default** only
  ([00-feature-list.md](00-feature-list.md)).
- Whether Sentry, Grafana Cloud and tracing are connected
  ([feature 39](features/39-health-and-monitoring.md)).
- Whether the landing page is deployed ([feature 33](features/33-landing-page.md)).
- Which Render blueprint and which storage service (R2 or Supabase) production uses
  ([01-system-overview.md](01-system-overview.md)).

## 5. Possible bugs to look at

No clear code bug was found while writing the guide. The items above are the places most worth a
second look, in this order: W1 and W2 (storage), U1 and U2 (missing admin screens), M1 and M2
(settings that differ between files) and W3 (fail-open limits).
