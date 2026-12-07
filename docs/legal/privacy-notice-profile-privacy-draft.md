# Private / public profiles — privacy notice section (DRAFT)

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed by Phase 20, so nobody is asked to accept this text.
> The feature stays off in production (`profile.privacy.v1` off, `PROFILE_PRIVACY_ENABLED=false`) until the owner
> confirms a lawyer has reviewed this section and the in-app help text. Items in **[square brackets]** are for the
> lawyer to decide or confirm.

## 1. What this is

You choose how much of your profile people see **before** you match.

- **Public:** everyone you could match with sees your whole profile (all photos and details).
- **Private:** people see a short **preview card**: your first name, age, verified badge, college and one cover
  photo, plus any details you choose to show. When two people like each other, both see the whole profile of the
  other. If you unmatch, the whole profile is hidden again at once.

You can switch at any time in **Settings → Privacy**. Switching to Private hides your other photos and details from
people you have not matched with straight away. Switching to Public shows everything straight away. People you have
already matched with keep seeing your whole profile.

## 2. What we do with your photos

- Your **cover photo** must be a clear photo of your face that matches your verified face. We check this with the
  same face-matching service we use for verification. **[confirm: the check compares the photo with your stored face
  template and stores only the result (match / no match), not a new template]**
- In Private mode your other photos are moved to separate storage that is not reachable from the public internet.
  They are shown only to you, to people you are currently matched with, and to Vouch staff when needed for
  safety or a legal request, through links that stop working after about 10 minutes.
- Moving photos takes a short while. Until a photo has moved it is already hidden from people you have not matched
  with.
- If your cover photo is removed, rejected or disabled, we choose another eligible photo. If none is left, your
  profile is hidden from discovery and we tell you.

## 3. What others can still work out

Hiding details does not stop all inference. For example, someone who sets a filter or a dealbreaker (such as a
height range or a language) may find that some profiles do or do not appear for them, which can hint at a detail
you hid. We apply filters and dealbreakers to all of your profile data, including hidden details, so the app works as
people expect. **[lawyer: confirm this wording and whether it needs to be surfaced in the in-app help]**

## 4. Data we keep

| Data                                 | Why                           | Kept                                       |
| ------------------------------------ | ----------------------------- | ------------------------------------------ |
| Your mode and the details you show   | To follow your choice         | Until you delete your account              |
| Which photo is your cover            | To show the preview           | Until you change it or delete your account |
| Result of the cover face check       | To allow Private mode         | Until the photo is removed                 |
| Moves of your photos between storage | To keep hidden photos private | Operational logs only, no photo content    |

Staff (moderators and admins) can always see full profiles, under the existing audit rules. Your own profile and your
data export are unchanged.

## 5. In-app help text (DRAFT — pending lawyer review)

> Private profiles show a short preview until two people like each other. Hidden photos are stored separately and
> are only shown to you and your matches. If you unmatch, they stop being shown.

(Hindi: `privacy.help.body` in `packages/i18n/src/hi-privacy.js`, for native-speaker review.)
