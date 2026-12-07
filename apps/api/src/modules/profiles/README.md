# profiles

Each user's profile, preferences, photos (metadata only) and sections, and the profile cards
other modules show. Photo files are owned by media; profiles stores only their object keys.

## Public API (`api.js`)

| Function        | Returns                                                                   |
| --------------- | ------------------------------------------------------------------------- |
| `getCards(ids)` | `ProfileCard`s of active profiles, in the order asked; others are skipped |
| `getCard(id)`   | One card or `null`                                                        |
| `isActive(id)`  | Whether the profile is active (Phase 8: swipes)                           |

Cards are cached in Redis as `profiles:card:{userId}` for 10 minutes and invalidated on every
change. The `profiles.cardFields` pipeline (owned here, empty in v1) runs on every read, after
the cache.

Phase 10 adds `hide(userId)` and `unhide(userId)` (moderation; idempotent; `profile.updated.v1`
only when the status changes), `statusOf(userId)` and `minApprovedPhotos` (client limits).

## HTTP routes (contracts in `packages/contracts/src/http/profiles.js`)

| Route                                | Auth | Use case                                                                |
| ------------------------------------ | ---- | ----------------------------------------------------------------------- |
| `GET /v1/me/profile`                 | user | `getMyProfile` (creates the empty profile if `user.created.v1` is late) |
| `PATCH /v1/me/profile`               | user | `updateMyProfile`: name, gender, interests, bio, age range              |
| `PUT /v1/me/profile/sections/{type}` | user | `putSection`: validated against the `sections` registry (empty in v1)   |
| `DELETE /v1/me/photos/{id}`          | user | `deleteMyPhoto`: idempotent; files are released through media           |
| `PUT /v1/me/photos/order`            | user | `reorderMyPhotos`: every current photo exactly once; the first is main  |

## Events

- **Emits:** `profile.updated.v1` on every change, with the `changed` fields (plus `status`
  when the status changed). Creating the empty profile emits nothing.
- **Consumes:**
  - `user.created.v1`: creates exactly one empty, `pending` profile (age range 18–30).
  - `photo.uploaded.v1`: shows the photo as `pending` at the smallest free position.
  - `photo.approved.v1`, `photo.rejected.v1`: update the photo and the profile's status. A
    photo the owner deleted stays deleted, and its late result is released.
  - `user.deleted.v1`: deletes the photo files through `media.deleteObjects`, then the
    profile (photos and sections cascade).

## Tables owned (schema `profiles`)

`profiles`, `photos`, `profile_sections`. View: `profiles.candidates_v` (for discovery).
A deleted photo keeps a `deleted` row without keys (a tombstone) so it cannot come back.

## Rules

- **Complete** (status `active`): a name, a gender, at least one interest
  (`interested_in`) and at least 2 approved photos. Otherwise `pending`. A completed profile
  that loses a photo goes back to `pending`. `hidden` is never left by an edit.
- **Own view:** deleted photos are hidden; rejected photos stay visible with `urls: null`.
- **Cards** show approved photos only, age (never the birth date) and the college name.

## Adapters

`pg/stores.js`, `redis/card-cache.js` (fails open), `http/routes.js`, `events/consumers.js`.

## Phase 16: Profile v2

Typed matching columns, the `prompts` section, the stricter requirements (looking for, bio of
30+ characters, 3+ interests, 1+ prompt, 2 approved photos), server-side onboarding state
(`PUT /v1/me/onboarding/step`, `POST /v1/me/onboarding/complete` emitting `profile.onboarded.v1`)
and `GET /v1/catalogs/profile`. See ADRs 0049–0052 and 0053. Links and phone numbers in text are
refused; a scan-rule hit saves the text and opens a safety review (`profile.text_flagged.v1`).

## Phase 20: private / public profiles

Flag `profile.privacy.v1` (`PROFILE_PRIVACY_ENABLED`, off in production). ADRs 0080 to 0086, runbook
`docs/runbooks/profile-privacy.md`.

- **One access function.** `profileViewFor(viewerId, targetId)` and the batch `viewsFor` return
  `full`, `preview` or `none` from the profile row, `matching.active_matches_v`, `safety.block_pairs_v` and
  `safety.active_bans_v` (the published view `profiles.visibility_v` exists for other modules). Every
  surface asks `getCardsFor(viewerId, ids)`; `getStaffCards` is for staff paths only. A test
  (`test/modules/privacy/no-bypass.test.js`) fails if any other module reads cards or the photo table.
- **Cards.** The Redis entry `profiles:card:v2:{userId}` holds `{mode, full, preview, cover}`, never viewer data or
  signed URLs (photos are `sign:` markers resolved per request). Invalidated on mode, field, cover, photo
  changes, finished moves and deletion. Match, unmatch, block and ban need no invalidation.
- **Cover.** `profiles.coverFaceCheck` is a pipeline owned here and contributed by safety (face match against the
  user's verified template, fail closed). If no eligible cover is left, the profile is hidden (`no_cover`) and the
  owner is notified (push `profile.cover_missing`, no photo data).
- **Photos.** Hidden photos move to `private-photos/` under new keys by `profiles.photoVisibility`; they count as
  hidden from the moment their `target_location` is private. `profiles.privacyTick` (5 min) and
  `profiles.privacyNightly` are the safety nets and publish `vouch_profile_privacy_*` gauges.
- **API.** `GET/PUT /v1/me/profile-privacy`, `POST /v1/me/profile-privacy/prompt-dismissed`,
  `GET /v1/me/profile/preview`. Event `profile.privacy_changed.v1`.
