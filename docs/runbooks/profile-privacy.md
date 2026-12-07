# Runbook: private / public profiles (Phase 20)

Flag `profile.privacy.v1` (env default `PROFILE_PRIVACY_ENABLED`, off in production). ADRs 0080 to 0086.

## Turning it on (owner checklist)

1. **CDN rule:** only `photos/` is public. Run `node scripts/check-cdn-rules.js --cdn https://cdn.example.app`; it
   must print `ok` and `403` for `backups/`, `id-cards/`, `private-photos/` and `uploads/`.
2. **R2 credentials:** the API's storage key must be able to read, write and delete `private-photos/`.
   `PROFILE_PRIVACY_CDN_PURGE_URL` and `_TOKEN` (the CDN purge endpoint) must be set, or purges are skipped
   (hidden photos are still unreachable by key, but a cached copy of an old public URL may live until it expires).
3. **Face provider** works in production (cover check). Fail-closed: if it is down, Private cannot be chosen.
4. **Lawyer review** of `docs/legal/privacy-notice-profile-privacy-draft.md` and the help text; then (owner decision)
   bump `PRIVACY_NOTICE_VERSION`.
5. Turn the flag on for an allowlist first; watch the dashboard `Vouch — Profile privacy`.

## Metrics and alerts

Dashboard `vouch-profile-privacy`. Alerts: `vouch-privacy-public-hidden-photo` (a hidden photo still under the
public prefix for 30 min) and `vouch-privacy-move-dead-letters` (move job in a dead-letter queue).

## Move-job failures (`profiles.photoVisibility`)

Symptoms: `vouch_profile_privacy_move_failures_total` rising, `vouch_profile_privacy_pending_moves` not falling,
dead-letter alert. A failed move is safe: the photo is already hidden (its `target_location` is private), only the
bytes are late.

1. `node scripts/dlq.js list` and look at the `bulk` dead letters for `profiles.photoVisibility`.
2. Typical causes: R2 outage or credentials (check `media` errors), the source object missing (a photo deleted
   during the move; the row is reconciled by the next run), CDN purge endpoint down (the move itself succeeds; the
   purge is retried by the job).
3. Fix the cause, then `node scripts/dlq.js retry <id>`. The job is idempotent: keys are derived from the old key,
   so a retry finds the copy already there. `profiles.privacyTick` (every 5 minutes) also re-queues stuck moves.

## CDN purge

Moves from public to private purge the old public URLs. To purge by hand, call the CDN's purge API for
`<CDN_BASE_URL>/photos/<key>` for the old keys (find them in the job log: keys only, never user ids), then confirm
the URL returns 403/404.

## Consistency alert (a public hidden photo)

`vouch_profile_privacy_public_hidden_photos > 0` for 30 minutes means a photo of a Private profile is still under
`photos/`. Check the move job first (above). If moves are healthy, run `profiles.photoVisibility` for the user
(`dlq`/enqueue by user id); the nightly job `profiles.privacyNightly` recomputes the gauge.

## "My private photo leaked"

1. Ask for the profile's public id and the URL. If the URL starts with `private-photos/` and has `X-Amz-Signature`,
   it was a signed link given to a match; it expires after `PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS` (300 s).
2. If it is a `photos/` URL of a photo that should be hidden: confirm the row (`profiles.photos.location`,
   `target_location`). If `location = 'public'` and `target_location = 'private'`, run the move job, then purge the
   CDN (above), then confirm 403/404.
3. Switch the user to Private/Public as they wish; unmatch or block as needed (access follows `matching.active_matches_v`
   at once). Record the incident under `docs/runbooks/incident.md`.
4. If the leak is a CDN rule fault, fix the rule first (`scripts/check-cdn-rules.js`), then purge.

## Signed-URL secret / credential rotation

Signed URLs use the storage access key (S3 presigning), not a separate secret. To rotate: create a new R2 API token,
set `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` in Render, redeploy, then revoke the old token. URLs signed with the
old key stop working immediately (clients refetch on 403, the apps do this once); at most ten minutes of links are
affected.

## Cache

Cards are cached as `profiles:card:v2:{userId}` (both variants, no viewer data, no signed URLs). If a stale card is
suspected, delete that key; the next read rebuilds it.
