# Feature 08 · Onboarding

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Right after sign-up, a new member fills in their profile over 12 short screens: name and gender,
who they want to meet, the age range, what they are looking for, photos, bio, interests, prompts,
three optional screens, and a summary. The server saves which screen they are on, so they can
continue on another device. A profile becomes **active**, which means other people can see it,
only when every required part is filled in.

## 2. Status and flag

**Status: Working.** The basic 12-screen flow has no flag.

The newer behaviour sits behind `onboarding.v2`. Its code default comes from `ONBOARDING_V2_ENABLED`,
which is `false` (`apps/api/src/platform/flag-registry.js`). With the flag on, a **pending**
(unfinished) profile can already open the app and see a "complete your profile" hub. The server
still refuses deck cards, swipes, search, Radar, Gossip posts and event joins with
`PROFILE_INCOMPLETE`. I cannot see the production Admin flags; this is the code default only.

## 3. What the user sees

1. "Step 1 of 12". They fill in each screen and press Next.
2. On a required screen, Next only works when the answer is valid. Lifestyle, Relationship style
   and Dealbreakers have a "Skip" button.
3. On the summary screen they choose profile privacy ([feature 11](11-profile-privacy.md)) and,
   if search is on, whether people can find them by search ([feature 24](24-search.md)).
4. If something is missing, they see "A few things are still missing. Go back to add them." and a
   list of links to the missing parts.
5. They press "Finish and start discovering". The next screen says "You are all set".
6. The first time the profile becomes active, a dialog says "You are live!" (`ActivationScreen`).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (OnboardingPage)
  participant A as API profiles
  participant P as Postgres
  participant O as Outbox / worker
  participant D as discovery
  W->>A: GET /v1/me/profile
  A-->>W: profile with onboarding.step, missingRequirements
  W->>A: PATCH /v1/me/profile (answers of one screen)
  A->>P: update profile, then applyChange (status) + profile.updated.v1
  W->>A: PUT /v1/me/onboarding/step {step}
  A->>P: setOnboarding (never past the first missing step)
  W->>A: POST /v1/me/onboarding/complete
  A->>P: check requirements, mark done, profile.onboarded.v1
  O->>D: onProfileOnboarded: queue the first deck build
```

## 5. Full code flow

1. **Routing:** `apps/web/src/app/App.jsx` → `RequireOnboarded` calls `useOnboarding`
   (`packages/features-core/src/onboarding/index.js`). If the step is `done`, it shows the app
   (`AppShell`). With `onboarding.v2` on, it also shows the app for a pending profile. Otherwise
   it redirects to `/onboarding`. An `ACCOUNT_PENDING_REVIEW` error sends the user to `/verify`.
2. **Load the profile:** `useOnboarding` uses `useMyProfile`
   (`packages/features-core/src/profile/index.js`) → `GET /v1/me/profile` → profiles
   `getMyProfile` (`apps/api/src/modules/profiles/application/profile.js`). `ensureProfile`
   makes an empty profile if the `user.created.v1` event has not arrived yet (`createEmptyProfile`
   → `stores.profiles.insertIfMissing`). `ownView` reads the profile, photos and sections in one
   snapshot and builds the answer with `ownProfileView` (`application/views.js`).
3. **Which screen:** `nextOnboardingStep` takes the saved step and caps it at
   `firstBlockingStep`, the first screen whose requirement is still missing. The order of screens
   is `ONBOARDING_STEPS`.
4. **Page:** `apps/web/src/pages/onboarding/OnboardingPage.jsx` → `OnboardingPage` shows one form
   per step: `BasicsForm`, `InterestedInForm` and `AgeRangeForm` from
   `apps/web/src/features/profile-fields/forms.jsx`, the v2 forms from
   `apps/web/src/features/profile-v2/forms.jsx`, and `PhotoManager` for photos
   ([feature 10](10-photos-and-moderation.md)).
5. **Saving answers:** each form calls `updateMyProfile` (`PATCH /v1/me/profile`) or
   `putProfileSection` for prompts. These are explained in [feature 09](09-profiles.md). Every
   change goes through **`applyChange`** (`apps/api/src/modules/profiles/application/changes.js`):
   - `requirementsOf` (`apps/api/src/modules/profiles/application/changes.js`) → `missingRequirements`
     (`apps/api/src/modules/profiles/domain/profile.js`).
     The required parts are:
     - name, gender, who they are interested in, and what they are looking for;
     - at least `MIN_APPROVED_PHOTOS` (2) approved photos;
     - a bio of at least `MIN_BIO_LENGTH` (30) characters;
     - at least `MIN_INTERESTS` (3) interests and `MIN_PROMPTS` (1) prompt;
     - a privacy choice.
   - `nextStatus`: `active` when nothing is missing, otherwise `pending`. A `hidden` profile stays
     hidden.
   - A profile is never active under 18 (`ageOn` against `AGE.MIN`).
   - The first time it becomes active, `markActivated` sets `activated_at`, so the "You are live!"
     dialog is due.
   - It emits `profile.updated.v1` with the changed fields, in the same transaction.
6. **Next button:** `useOnboarding` → `next` → `goTo` → `saveOnboardingStep`
   (`PUT /v1/me/onboarding/step`) → `profiles.saveOnboardingStep`. The server works out the first
   blocking step again (`STEP_OF_REQUIREMENT`). A step past it → `VALIDATION_FAILED` "Finish the
   required steps first." with `details.allowedStep`. A finished onboarding keeps step 12.
   `setOnboarding` saves `onboarding_step`.
7. **Finish:** `finish` → `completeOnboarding` (`POST /v1/me/onboarding/complete`) →
   `profiles.completeOnboarding`. Anything still missing → `ONBOARDING_INCOMPLETE` (409) with
   `details.missing`. Otherwise it calls `applyChange` with `onboarding_completed_at` and emits
   **`profile.onboarded.v1`**. Calling it a second time does nothing new.
8. **First deck:** discovery `onProfileOnboarded`
   (`apps/api/src/modules/discovery/application/consumers.js`) → `builds.enqueueBuild(userId,
'initial')`, so the deck is ready before Discover opens
   ([feature 12](12-discovery-and-recommendations.md)). `onProfileUpdated` also rebuilds the deck
   when important fields change, and drops it when the profile stops being active.
9. **Client update:** on success the hook clears the `keys.me()` and `keys.deck()` caches and
   tracks `onboarding_completed`. The page shows "You are all set", then navigates to `/`.
10. **"You are live!":** `apps/web/src/features/profile-status/ProfileStatus.jsx` →
    `ActivationScreen` shows when `profileState.showActivation` is true. Closing it calls
    `markActivationSeen` (`PUT /v1/me/profile/activation-seen` → `profiles.markActivationSeen`),
    so it never shows again.

## 6. Data flow with fake examples

`PUT /v1/me/onboarding/step` with `{ "step": 6 }`. Answer: `{ "step": 6, "completedAt": null }`.

If photos are still missing (step 5 blocks):

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Finish the required steps first.",
    "details": { "allowedStep": 5 },
    "requestId": "req-fake-1"
  }
}
```

`POST /v1/me/onboarding/complete`. Answer:
`{ "completedAt": "2026-12-30T10:00:00.000Z", "status": "active" }`.

## 7. Tables and Redis keys

`profiles.profiles` (`onboarding_step`, `onboarding_completed_at`, `status`, `activated_at`,
`activation_seen_at`), `profiles.photos`, `profiles.profile_sections`, `platform.outbox`. Redis: the card
cache is cleared (`cards.invalidate`), and discovery's build queue gets a job.

## 8. External services

None directly. Photos use storage and moderation ([feature 10](10-photos-and-moderation.md)).

## 9. Security checks and limits

- The server, not the client, decides which steps are allowed and whether the profile is
  complete.
- A profile is never active under 18.
- Bio and prompt text is checked (`screenProfileText`): links and phone numbers are refused with
  `PROFILE_TEXT_REJECTED`.
- Pending profiles cannot get deck cards, swipe, search, use Radar or post (`PROFILE_INCOMPLETE`).

## 10. What can go wrong

| Problem                    | Code                     | User sees                                   |
| -------------------------- | ------------------------ | ------------------------------------------- |
| Jumping ahead              | `VALIDATION_FAILED`      | The app stays on the first missing step     |
| Finish with gaps           | `ONBOARDING_INCOMPLETE`  | The missing list (`MissingList`)            |
| Bio with a phone number    | `PROFILE_TEXT_REJECTED`  | The field error                             |
| Photos still in review     | —                        | "Photos" stays missing until 2 are approved |
| Account waiting for review | `ACCOUNT_PENDING_REVIEW` | Sent to `/verify`                           |

## 11. Tests that cover it

- `apps/api/test/modules/profiles/use-cases.test.js`.
- `apps/api/test/modules/phase16/profile-abuse.integration.test.js`.
- `apps/api/test/modules/phase24/api.integration.test.js` (pending access and activation).
- `packages/features-core/test/hooks.test.jsx` (`useOnboarding`).

## 12. Summary

1. There are 12 screens, and the current step is saved on the server.
2. The server never lets a user go past the first missing requirement.
3. Every change runs `applyChange`, which recalculates `active` or `pending` and emits `profile.updated.v1`.
4. Finishing emits `profile.onboarded.v1`, and discovery builds the first deck.
5. `onboarding.v2` (off by default) lets pending profiles into the app with limits.
