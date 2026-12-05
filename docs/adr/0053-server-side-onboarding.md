# 0053 — Server-side onboarding

- Status: Accepted (Phase 16, Stage 2)

## Context

Onboarding grew from 4 to 12 screens. Until Phase 15 the position lived only on the device
(`vouch.onboarding.<id>` in device storage), so a new phone or a cleared browser restarted it,
and the server could not tell who had finished.

## Decision

- **The server holds the position.** `profiles.profiles.onboarding_step` (0 to 12) and
  `onboarding_completed_at`. `PUT /v1/me/onboarding/step` saves `{ step }`: going back is
  allowed, going past the first screen whose requirement is still missing is
  `VALIDATION_FAILED`. The device keeps nothing about onboarding any more.
- **Screens** (server number = index + 1): basics, interestedIn, ageRange, lookingFor, photos,
  bio, interests, prompts, lifestyle, relationshipStyle, dealbreakers, summary. The last three
  before the summary are optional and have **Skip**. Both apps share the flow in
  `@vouch/features-core` (`useOnboarding`); only the screens differ.
- **Completion is checked on the server.** `POST /v1/me/onboarding/complete` re-reads every
  requirement under the profile lock. Anything missing is `ONBOARDING_INCOMPLETE` (409) with
  `details.missing`. On success it sets `onboarding_completed_at`, emits
  `profile.onboarded.v1` once (it queues the first deck build) and is idempotent: a repeat
  returns the same time. A client cannot finish onboarding by skipping screens.
- **"Complete your profile".** An account made before Phase 16 that the upgrade migration
  moved to `pending` (ADR 0051) sees one screen listing only what is missing, with the editor
  for each item on the same screen (a not-yet-onboarded account cannot open the profile tab),
  then the same complete route. It is recognised by: legacy requirements met, new ones
  missing, and a saved step of 0 (see ADR 0051).
- **Analytics** stay the existing allow-listed `onboarding_step_completed { step }` (the step
  names are now twelve) and `onboarding_completed`, so the drop-off funnel is visible.
- Photos: the screen continues at two **approved** photos, as the profile requirements say
  (the PhotoManager already shows the review state).

## Consequences

- Resume works across devices. The old device-side confirmed-steps record is gone, with its
  test replaced by one that checks the server calls.
- Onboarding pieces are lazy-loaded with the onboarding route, so the initial JS stays under
  the 200 KB budget (169.9 KB gzipped after this stage).
