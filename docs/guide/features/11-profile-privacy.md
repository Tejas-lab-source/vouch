# Feature 11 · Profile privacy (public or private)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A member chooses **public** or **private**. A public profile shows in full to everyone who may see
it. A private profile shows only a **preview** to strangers: one cover photo of the member's own
verified face, plus only the fields they picked. The full profile opens only to people they have
matched with. The other photos are moved to private storage and served with short-lived links.

Real-life example: a shop window shows one item. You go inside to see the rest, and you can only
go inside after the shop says yes (a match).

## 2. Status and flag

**Status: Built but switched off by default.** The flag is `profile.privacy.v1`, and its code
default comes from `PROFILE_PRIVACY_ENABLED`, which is `false`
(`apps/api/src/platform/flag-registry.js`). With the flag off, every new profile is public
(`createEmptyProfile` in `apps/api/src/modules/profiles/application/profile.js`), and
`PUT /v1/me/profile-privacy` answers `PROFILE_PRIVACY_UNAVAILABLE`. I cannot see the production
Admin flags; this is the code default only.

Private mode needs a cover photo that matches the account's face template. In practice that means
an account that passed the face check ([feature 02](02-sign-up-face-check.md)).

Settings (code defaults): `PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS` 300,
`PROFILE_PRIVACY_COVER_RECHECK_SECONDS` 3600, `PROFILE_PRIVACY_PROMPT_SNOOZE_DAYS` 7, and
`PROFILE_PRIVACY_MOVE_BATCH` 50.

## 3. What the user sees

1. In onboarding, on the summary screen, they choose public or private (`OnboardingPrivacyChoice`).
2. Older members who never chose see a one-time prompt (`PrivacyPrompt`). "Later" hides it for 7
   days.
3. In Settings → Profile privacy (`ProfilePrivacySettings`) they switch the mode, pick the cover
   and tick the fields to show in the preview.
4. If private is not possible, they see why: no photo, no photo of their face, or no face check
   yet (`unavailableReason`).
5. "See as others see you" shows the preview ([feature 09](09-profiles.md)).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (ProfilePrivacySettings)
  participant A as API profiles
  participant F as safety coverFaceCheck
  participant P as Postgres
  participant J as Job profiles.photoVisibility
  participant S as Storage
  W->>A: PUT /v1/me/profile-privacy {mode private, coverPhotoId}
  A->>F: is each photo the member's own face?
  A->>P: setPrivacy, photo targets, applyChange
  A->>P: outbox profile.privacy_changed.v1
  A-->>W: privacy view
  J->>A: reconcile
  J->>S: move non-cover photos to private storage
  Note over W,S: A stranger sees a preview. A match gets the full card with links that last 5 minutes.
```

## 5. Full code flow

1. **Read:** `GET /v1/me/profile-privacy` → `getProfilePrivacy`
   (`apps/api/src/modules/profiles/application/privacy.js` → `makePrivacyUseCases`) → `current`:
   - `enabled(userId)` reads the flag.
   - `load` reads the profile and photos in one snapshot.
   - **`checkPhotos`** runs the face check for approved photos that are due. "Due" means not
     checked yet, `no_template`, or not a match and older than `PROFILE_PRIVACY_COVER_RECHECK_SECONDS`.
     It calls the pipeline `COVER_FACE_CHECK` (`profiles.coverFaceCheck`), which safety serves in
     `apps/api/src/modules/safety/application/cover-face.js`. That searches the face collection
     and accepts only a hit for this account. Results are `match`, `no_match` or `no_template`,
     saved with `setFaceMatch`. On an error the photo is simply not eligible this time (fail
     closed).
   - `privacyView` returns the mode, `visibleFields`, the cover, `eligiblePhotoIds`,
     `privateAvailable`, `unavailableReason`, `promptDue` and `movePending`.
2. **Change:** `PUT /v1/me/profile-privacy` → `putProfilePrivacy`:
   - The flag must be on (`PROFILE_PRIVACY_UNAVAILABLE` otherwise).
   - `checkPhotos` runs **before** the transaction, because it calls an outside provider.
   - In the transaction it locks the profile and photos. The mode is required ("Choose public or
     private.").
   - `normaliseVisibleFields` keeps only known preview fields, in catalog order.
   - For private: the cover must be eligible. `pickCover` chooses it, else
     `PROFILE_PRIVACY_NO_COVER`.
   - `setPrivacy` saves the mode, fields, cover, `privacy_chosen_at` and clears the snooze.
   - `applyTargets` sets each approved photo's `target_location`. In private mode every photo
     except the cover goes to `private`.
   - `applyHidden(..., { remove: ['no_cover'] })` lifts the "no cover" hide.
   - `applyChange` with `['privacy']` recalculates the status (a new member is not complete until
     they choose).
   - It emits **`profile.privacy_changed.v1`** with `change` (`mode`, `fields` or `cover`).
   - After the commit, `cards.invalidate`.
3. **Snooze:** `POST /v1/me/profile-privacy/prompt-dismissed` → `snoozeProfilePrivacyPrompt` sets
   `privacy_prompt_snoozed_until` to now plus 7 days.
4. **Moving files:** profiles `onPrivacyChanged` (`apps/api/src/modules/profiles/application/events.js`)
   clears the card cache and queues `enqueueReconcile`. The job `profiles.photoVisibility`
   (`apps/api/src/modules/profiles/application/visibility.js` → `photoVisibility`):
   - Calls `privacy.reconcile`, which re-checks faces and picks or replaces the cover. If no
     cover is left, it hides the profile with `no_cover` and emits `cover_missing`.
   - `movePhoto` copies each photo whose `location` differs from `target_location` between
     public and private storage.
   - The schedules `profiles.privacyTick` (every 5 minutes) and `profiles.privacyNightly`
     (`41 3 * * *`) pick up any moves that were missed.
5. **Who sees what:** every card read goes through
   `apps/api/src/modules/profiles/application/cards.js` → `getCardsFor(viewerId, ids)`. It asks
   `stores.access.viewsFor` (one SQL statement in `apps/api/src/modules/profiles/adapters/pg/`
   that checks active matches, block pairs and bans). Then `decideView`, which is `profileView`
   in `packages/domain/src/visibility.js`:
   - yourself → `full`
   - inactive, banned or blocked → `none`
   - public → `full`
   - private → `full` only for an active match, otherwise `preview`
     A full private card gets signed links (`withSignedUrls`) that last
     `PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS`. Staff get full cards through `getStaffCards`.
6. **Notification:** notifications `onProfilePrivacyChanged`
   (`apps/api/src/modules/notifications/application/consumers.js`) sends `profile.cover_missing`
   when the cover was lost ([feature 25](25-notifications.md)).

## 6. Data flow with fake examples

```json
{ "mode": "private", "coverPhotoId": "ph-1…", "visibleFields": ["age", "college", "interests"] }
```

The answer (shortened):

```json
{
  "enabled": true,
  "mode": "private",
  "coverPhotoId": "ph-1…",
  "eligiblePhotoIds": ["ph-1…"],
  "privateAvailable": true,
  "unavailableReason": null,
  "movePending": true
}
```

## 7. Tables and Redis keys

`profiles.profiles` (`visibility_mode`, `visible_fields`, `cover_photo_id`, `privacy_chosen_at`,
`privacy_prompt_snoozed_until`, `hidden_reasons`), `profiles.photos` (`location`,
`target_location`, `face_match`, `face_checked_at`), `safety.face_templates` (read), and the views
`matching.active_matches_v`, `safety.block_pairs_v` and `safety.active_bans_v`. Redis: the card
cache and the BullMQ `profiles` queue.

## 8. External services

AWS Rekognition `SearchFacesByImage` (through safety's face provider) for the cover check. File
storage, for public and private buckets. If the face provider is down, private mode cannot be
chosen, because it fails closed.

## 9. Security checks and limits

- One access rule (`profileView`) for every surface: deck, likes, matches, chat, Radar and push.
- Private photos are served only with signed links that last 5 minutes.
- The cover must be the member's own verified face, so nobody can hide behind someone else's
  photo.
- Hidden data (photo keys) never reaches logs.

## 10. What can go wrong

| Problem             | Code                          | User sees                                      |
| ------------------- | ----------------------------- | ---------------------------------------------- |
| Flag off            | `PROFILE_PRIVACY_UNAVAILABLE` | No privacy settings                            |
| No eligible cover   | `PROFILE_PRIVACY_NO_COVER`    | The unavailable reason                         |
| No mode             | `VALIDATION_FAILED`           | "Choose public or private."                    |
| Cover deleted later | —                             | Profile hidden (`no_cover`) and a notification |

## 11. Tests that cover it

- `apps/api/test/modules/privacy/privacy.integration.test.js`,
  `access-matrix.integration.test.js` and `no-bypass.test.js`.
- `apps/api/test/modules/privacy/visibility-jobs.test.js`.

## 12. Summary

1. Public shows the full profile. Private shows a preview, and the full profile only to matches.
2. The cover must be the member's own verified face, checked through safety.
3. Non-cover photos move to private storage through a background job.
4. Every card goes through `profileView`, and private photos use 5-minute links.
5. It is off by default behind `profile.privacy.v1`.
