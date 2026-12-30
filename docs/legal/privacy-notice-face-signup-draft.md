# Vouch phone + face sign-up — privacy notice changes (DRAFT, "2026-12-draft-5")

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed (it stays `2026-12-draft-4`), so no
> existing user is asked to accept this text yet. Phone + face sign-up stays switched off in
> production (`FACE_SIGNUP_ENABLED=false`, flag `auth.face_signup.v1` off) until the owner
> confirms that a lawyer has reviewed this text. When approved, this text becomes notice version
> `2026-12-draft-5` (or the final version name): the in-app notice (`packages/i18n/src/privacy-notice.js`,
> English and Hindi), `PRIVACY_NOTICE_VERSION` and the shipped-versions list change together,
> and everyone is asked to accept it again. Items in **[square brackets]** are for the lawyer to
> decide or confirm.

## Phase 32 status (ADR 0145)

> **Not yet reviewed by a lawyer.** The text of sections 1a, 2, 2a, 3, 4 and 5a (the no-phone
> route) is now built into the apps as notice version **`2026-12-draft-5`**
> (`packages/i18n/src/privacy-notice.js`), status `draft`. It ships in every app build but is
> **not** the default: `PRIVACY_NOTICE_VERSION` stays `2026-12-draft-4` until the owner changes
> it. Face sign-up stays closed (`privacy_notice` block on the staff page) until the server's
> version is one listed in `FACE_SIGNUP_NOTICES` (`packages/contracts/src/common/codes.js`), so no
> face member can join without having accepted this text and the separate face-data consent.
> Changing the setting asks every existing member to accept the new version at their next
> sign-in (the usual notice-version rule). The in-app text says nothing about legal review; this
> note stays in the docs only. The Hindi notice is prepared after the lawyer approves the English.

## What changes and why

Phase 30 adds a second way to join Vouch for people who do not have a college email: a
mobile number, any email address, a photo of their face and a short live face check. Such an
account is shown as **"Face verified"**. Its college is only **claimed** (chosen by the person)
and is **not confirmed** until a student ID is approved by a moderator. Until then the account
can use profile, Discover, likes, matches, chat, safety tools and settings, but not Clubs, the
Feed, the College Hub, Events, Gossip, Radar or People Search.

## Two modes (Phase 31, ADR 0144)

Face sign-up runs in one of two modes, chosen by the setting `FACE_SIGNUP_PHONE_REQUIRED`:

- **Phone step on** (`true`, the code default; needs SMS): the Phase 30 text below applies as written.
- **Phone step off** (`false`, the free plan today; no SMS is sent): use the **"without the phone
  step"** variants below (sections 1a, 2a and 5a). They say nothing about a mobile number.

The notice that is published must match the mode production runs in **at that time**. If the
owner later turns the phone step on (`docs/runbooks/face-signup-phone.md`), the phone wording is
added in the same release, and the notice version changes so everyone is asked again. Members
who joined without a phone keep their accounts; their notice record shows the version they
accepted. **[confirm with the lawyer that one notice with both variants, shown by mode, is fine,
or whether two separate versions are needed]**

## 1. Replacement for "If you do not have a college email…" (section "What we collect")

> If you do not have a college email, you can join with your phone and your face instead:
> your mobile number (checked with a code by SMS), any email address you use (checked with a
> code), a clear photo of your face (the reference photo), a short live face check, your date of
> birth, the college you say you attend and your expected graduation year. Your account is then
> shown as **"Face verified"**. The college you choose is **not shown to anyone** and is used only
> to suggest people in your area, until you upload your student ID and a moderator confirms it.
> Your phone number is kept the same way as your email: a fingerprint plus the encrypted number.
> It is never shown on your profile. **[confirm wording of "suggest people in your area"]**

### 1a. Without the phone step (`FACE_SIGNUP_PHONE_REQUIRED=false`)

> If you do not have a college email, you can join with your face instead: any email address you
> use (checked with a code), a clear photo of your face (the reference photo), a short live face
> check, your date of birth, the college you say you attend and your expected graduation year.
> Your account is then shown as **"Face verified"**. The college you choose is **not shown to
> anyone** and is used only to suggest people in your area, until you upload your student ID and
> a moderator confirms it. We do not ask for your mobile number to join. To stop one device being
> used to make many accounts, we keep a fingerprint of an installation id of the app for 24 hours
> and count sign-ups from it. **[confirm: the device fingerprint is a one-way hash, kept only in
> the rate-limit store for 24 hours]**

## 2. New paragraph in "Biometric data (the live face check)"

> If you join with your phone and your face, the live face check is part of joining. We ask for
> a separate consent first; if you refuse, you can join with a college email instead. The check
> is compared with your reference photo, and an estimate of your age range is made from it, to
> check that you are a real, live person and an adult. A face check does not show that you are a
> student. The age estimate and the comparison scores are kept with
> the record of the check (not shown to you or to other members) **[confirm retention: proposed
> "while your account exists, and 1 year after deletion for safety and legal claims"]**. If the
> check cannot confirm you automatically (for example any part of the estimated age range is
> under 18, there is no estimate, or your face
> looks like another account's), a trained moderator looks at it and decides. We never refuse an
> account automatically because of an age estimate; a person decides.

### 2a. Without the phone step

> The same text as section 2, with its first sentence as: "If you join with your face, the live
> face check is part of joining." (no mention of a phone).

## 3. New paragraph "Face-verified members and what others see"

> Members who joined with a college email or a student ID are **verified students**. Members who
> joined with a live face check (with or without a phone) are **face verified**: we confirmed they are a real adult
> person, not that they are a student of a particular college. Their profile says "Face
> verified" and never shows a college. Before you first see a face-verified member in Discover,
> we tell you, and you can choose **"Only show verified students"** at any time in Settings. That
> setting works both ways: with it on, you see only verified students, and only verified
> students see you.

## 4. Upgrading with a student ID

> A face-verified member can upload a student ID later. They take a new live check, and a
> moderator compares the ID with the reference photo and confirms the college the ID shows. If the
> ID shows a different college from the one chosen at sign-up, the moderator corrects it and the
> correction is recorded. After approval the account is a verified student, and the graduation
> rules for students apply. **[confirm: ID image retention unchanged — deleted within 30 days of
> the decision]**

## 5. Retention table additions

| Data                                   | Why                                                          | What we keep                                                                                     |
| -------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Mobile number                          | One account per person; safety; sign-in                      | Fingerprint + encrypted number while the account exists; as today for banned accounts            |
| The SMS sign-up check (before joining) | To prove the number is yours                                 | A random one-time ticket, 30 minutes, stored only as a fingerprint; the number sealed with it    |
| Claimed college, graduation year       | Suggestions in your area; graduation                         | While the account exists; replaced by the confirmed college after a student ID is approved       |
| Age-range estimate, comparison scores  | To estimate an age range (not proof of age); duplicate check | **[confirm retention]**                                                                          |
| Why an account was held for review     | So a moderator can decide                                    | Visible to staff only; with the review record **[confirm retention]**; never shown to the member |

### 5a. Without the phone step

The rows "Mobile number" and "The SMS sign-up check" do not apply to accounts made without the
phone step; add this row instead:

| Data                               | Why                                  | What we keep                                                             |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| Device sign-up count (fingerprint) | One device cannot make many accounts | A one-way fingerprint of the app's installation id and a count, 24 hours |

A member who joined without a phone may add one later where a feature needs a verified phone;
the "Mobile number" row then applies to them.

## 6. Service providers

No new provider. Amazon Web Services (Mumbai) also estimates the age range from the live check
(`DetectFaces`). SMS codes are sent by MSG91 under the registered DLT templates (phone step on only; with it off,
no SMS provider receives any data).

## 7. Store privacy labels

`docs/store/privacy-labels.md` must add, before the flag is turned on: **Contact Info → Phone
Number** (phone step on only) (account management, app functionality; linked to the user; not used for tracking) and
**Sensitive Info / Biometric** — face template and live-check frame (app functionality and fraud
prevention; linked; not for tracking). **[confirm the Google Play Data safety categories]**

## 8. Hindi

The Hindi version of the final text is prepared from the approved English text, reviewed by a
native speaker, and shipped in the same release. **[native-speaker review required]**
