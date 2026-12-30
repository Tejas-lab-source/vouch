# Feature 09 · Profiles

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

A profile is what other students see: first name, age, college, photos, bio, interests, prompts
and optional lifestyle answers. The owner can edit it at any time on the Profile page and preview
how others see it. The server checks every change, recalculates whether the profile is complete,
and tells the other modules about it with an event.

## 2. Status and flag

**Status: Working.** There is no flag for editing.

The newer fields from "profile v2" (looking for, interests, prompts, lifestyle, dealbreakers) are
always stored. The preview card depends on the privacy feature ([feature 11](11-profile-privacy.md)).

## 3. What the user sees

1. They open **Profile** (`/profile`) and see their photos and answers grouped in sections.
2. They tap a section, change it and press Save. If it fails, the error appears beside the field,
   for example "Links and phone numbers are not allowed here. Share them in chat once you match."
3. They can delete an optional section, for example their prompts beyond the first.
4. "Preview" shows the card that others see.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (ProfilePage)
  participant A as API profiles
  participant P as Postgres
  participant O as Outbox / worker
  participant D as discovery
  participant S as safety
  W->>A: PATCH /v1/me/profile {bio, interests}
  A->>A: screenProfileText (links, phones, scan rules)
  A->>P: lock profile, save, applyChange
  A->>P: outbox profile.updated.v1 (+ profile.text_flagged.v1)
  A-->>W: own profile view
  O->>D: onProfileUpdated: rebuild or drop deck
  O->>S: onProfileTextFlagged: open a review case
```

## 5. Full code flow

1. **Web:** `apps/web/src/pages/profile/ProfilePage.jsx` → `ProfilePage` reads `useMyProfile`
   and saves with `useUpdateProfile` (both in `packages/features-core/src/profile/index.js`).
   `useUpdateProfile` calls `updateMyProfile` (`PATCH /v1/me/profile`). Prompts use
   `useSavePrompts` → `putProfileSection`.
2. **Answer choices:** `useProfileCatalog` → `GET /v1/catalogs/profile`. The route in
   `apps/api/src/modules/profiles/adapters/http/routes.js` returns `profileCatalogDocument`
   (`packages/contracts/src/catalogs/profile.js`) with an ETag and one hour of caching. If the
   client sends the same ETag, the answer is `304 Not Modified` and no data is sent again.
3. **Validation:** the zod schema of the contract checks types and lengths before the use case
   runs (`platform/use-case.js`).
4. **`apps/api/src/modules/profiles/application/profile.js` → `makeProfileUseCases` →
   `updateMyProfile`:**
   - **Text check first, before any lock:** `screenProfileText` → `checkProfileText`
     (`packages/domain/src/text-safety.js`). A link, an email or a phone number →
     `PROFILE_TEXT_REJECTED` with `details.reasons`. Scan-rule hits, such as asking for money,
     are kept for review, but the text is still saved.
   - `change(userId, edit)` → `ensureProfile`, then a transaction that locks the row
     (`findForUpdate`).
   - `mergeAgeRange`: `minAge` must not be above `maxAge`.
   - It builds `next` and the list of `changed` fields. There are special rules for the
     relationship style: an answer needs a visibility, and removing the answer removes the
     visibility too.
   - `invalidDealbreakers` (`domain/profile.js`): a dealbreaker must point at a real answer, not
     "prefer not to say".
   - Old clients may still send `onlyMyCollege`. It is translated into the newer college filter
     and visibility settings and emits `discovery.settings_changed.v1`
     ([feature 13](13-discovery-settings-and-clusters.md)).
   - `flagText` emits `profile.text_flagged.v1` once for each scan-rule hit.
   - `applyChange` (`application/changes.js`) recalculates the status and emits
     `profile.updated.v1`. See [feature 08](08-onboarding.md), step 5.
   - After the commit, `cards.invalidate(userId)` clears the cached card in Redis.
   - It returns `ownView(userId)`.
5. **Sections (prompts):** `PUT /v1/me/profile/sections/{type}` → `profiles.putSection`. The type
   must be known in the section registry (`UNKNOWN_SECTION_TYPE` otherwise). The `schemaVersion`
   must match, the data must pass the section's zod schema, and every prompt answer is checked
   like the bio. Then `stores.sections.upsert` runs and `applyChange` with `changed: ['sections']`.
   `DELETE /v1/me/profile/sections/{type}` → `profiles.deleteSection`.
6. **Preview:** `GET /v1/me/profile/preview` → `getProfilePreview`
   (`apps/api/src/modules/profiles/application/privacy.js`) → `previewOf`, which builds the card
   that others see. An incomplete profile → `PROFILE_INCOMPLETE`.
7. **Listeners:**
   - Discovery `onProfileUpdated` (`apps/api/src/modules/discovery/application/consumers.js`)
     drops the deck of a profile that is no longer active. It queues a rebuild when a field that
     decides who sees whom changes (`ELIGIBILITY_FIELDS`), or a lighter one for ranking fields
     (`TUNING_FIELDS`).
   - Safety `onProfileTextFlagged` (`apps/api/src/modules/safety/application/cases.js`) opens a
     report from the system user with a category, a priority and an SLA (service level: how soon a
     moderator should look). A suspected minor is `urgent`.
8. **Screen update:** the hook writes the returned view into the React Query cache, so the page
   shows the saved values at once.

## 6. Data flow with fake examples

```http
PATCH /v1/me/profile
Authorization: Bearer eyJ…fake

{ "bio": "Final-year CS student who loves chai and chess.", "interests": ["chess", "music", "travel"] }
```

The answer is the full own-profile view. A few fields:

```json
{
  "publicId": "u_fake123",
  "name": "Aarav",
  "status": "active",
  "missingRequirements": [],
  "bio": "Final-year CS student who loves chai and chess.",
  "interests": ["chess", "music", "travel"]
}
```

## 7. Tables and Redis keys

`profiles.profiles`, `profiles.profile_sections`, `profiles.photos` (read), `platform.outbox`,
`safety.reports` (for flagged text). Redis: the profile card cache, cleared by `cards.invalidate`.

## 8. External services

None.

## 9. Security checks and limits

- Every change is checked on the server: the zod contract, the text rules and the dealbreaker
  rule.
- The row is locked while it is edited, so two saves cannot overwrite each other half-way.
- Links, emails and phone numbers are refused in bios and prompts, which makes it harder to move
  people off the app.
- Flagged text goes to a moderator.

## 10. What can go wrong

| Problem                          | Code                    | User sees                                                       |
| -------------------------------- | ----------------------- | --------------------------------------------------------------- |
| Link or phone in the text        | `PROFILE_TEXT_REJECTED` | A field error                                                   |
| Minimum age above maximum        | `VALIDATION_FAILED`     | "minAge must not exceed maxAge."                                |
| A dealbreaker without an answer  | `VALIDATION_FAILED`     | "A dealbreaker needs an answer other than "prefer not to say"." |
| Unknown section                  | `UNKNOWN_SECTION_TYPE`  | `common.error`                                                  |
| Preview of an incomplete profile | `PROFILE_INCOMPLETE`    | "Finish your profile first."                                    |

## 11. Tests that cover it

- `apps/api/test/modules/profiles/use-cases.test.js`, `domain.test.js` and `views.test.js`.
- `apps/api/test/modules/phase16/profile-abuse.integration.test.js`.
- `packages/features-core/test/hooks.test.jsx`.

## 12. Summary

1. Edits go through `PATCH /v1/me/profile` and the section routes.
2. Text is checked first: links and phone numbers are refused, and risky phrases are flagged.
3. Each change locks the row, recalculates the status and emits `profile.updated.v1`.
4. Discovery rebuilds or drops decks, and safety reviews flagged text.
5. The preview shows the card exactly as others see it.
