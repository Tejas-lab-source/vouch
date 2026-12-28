# "Verified students only" claims — inventory and replacements (Phase 30, correction A4)

> **Launch blocker.** Every claim marked **Becomes false** must be replaced (English and Hindi)
> in the same release that turns phone + face sign-up on (`auth.face_signup.v1`). The current
> texts stay while the flag is off, because today they are true: every account joins with a
> college email or a student ID. Replacements are prepared below; Hindi replacements need a
> native speaker's review. App-side safeguards are already built: "Only show verified students"
> (off by default), the one-time notice with that switch before a student sees any face-verified
> account, the "Face verified" badge and no college chip on face accounts.

Searched: `packages/i18n/src` (all English and Hindi catalogs), `packages/i18n/src/privacy-notice.js`,
`apps/landing/index.html`, `apps/web/index.html`, `apps/mobile/app.json`, `docs/store/`.

## Becomes false when face sign-up is on (replace)

| #   | Where                                                                                                            | Current text                                                                                                               | Replacement (English)                                                                                                                         | Replacement (Hindi, NEEDS REVIEW)           |
| --- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | `en.js` `app.tagline` (web + mobile)                                                                             | Dating for verified college students.                                                                                      | Dating for college students, with every member verified.                                                                                      | कॉलेज छात्रों के लिए डेटिंग, हर सदस्य सत्यापित।     |
| 2   | `en.js` `brand.audience`                                                                                         | Only for verified college students in India                                                                                | For college students in India. Every member is verified.                                                                                      | भारत के कॉलेज छात्रों के लिए। हर सदस्य सत्यापित है। |
| 3   | `apps/web/index.html` meta description                                                                           | Vouch — dating for verified college students.                                                                              | Vouch — dating for college students, with every member verified.                                                                              | (English only)                              |
| 4   | `apps/landing/index.html` `<title>` and `og:title`                                                               | Vouch — dating for verified college students                                                                               | Vouch — dating for college students, every member verified                                                                                    | (English only)                              |
| 5   | `apps/landing/index.html` meta description                                                                       | Vouch is a dating app only for verified college students. Sign in with your college email, meet people from your campus, … | Vouch is a dating app for college students. Join with your college email, or with your phone and a live face check, and meet people near you. | (English only)                              |
| 6   | `apps/landing/index.html` `og:description`                                                                       | … Only verified students.                                                                                                  | … Every member is verified.                                                                                                                   | (English only)                              |
| 7   | `apps/landing/index.html` hero ("with verified students from your campus")                                       | … with verified students from your campus.                                                                                 | … with verified members near your campus.                                                                                                     | (English only)                              |
| 8   | `apps/landing/index.html` "Real students only" card                                                              | Real students only — Every account is verified with a college email. No fake profiles from outside.                        | Real, verified people — Every account is verified: with a college email, or with a live face check. Look for the "College verified" badge.    | (English only)                              |
| 9   | `apps/landing/index.html` FAQ "Who can join?"                                                                    | Students aged 18 or older at a college on Vouch, using their official college email.                                       | Students aged 18 or older. Join with your official college email, or with your phone and a live face check if you do not have one.            | (English only)                              |
| 10  | `apps/landing/index.html` footer                                                                                 | Dating and campus life for verified college students in India.                                                             | Dating and campus life for college students in India.                                                                                         | (English only)                              |
| 11  | `privacy-notice.js` (draft-4) "If you do not have a college email, you can verify with your student ID instead…" | describes the student-ID route only                                                                                        | See `docs/legal/privacy-notice-face-signup-draft.md` section 1                                                                                | Prepared from the approved English text     |
| 12  | `docs/store/privacy-labels.md`                                                                                   | no phone number or biometric entries                                                                                       | Add Phone Number and Biometric entries (draft section 7)                                                                                      | —                                           |
| 13  | Store listings (App Store / Play) — not in the repo                                                              | **[owner to check]** any "only verified college students" wording                                                          | Same as #1 / #2                                                                                                                               | Same as #1 / #2                             |

## Stays true (no change)

These describe features that only verified students can use (face accounts are locked out by the
server and see "Upload student ID"), or describe verified students explicitly:

| Where                                                                             | Text                                                             | Why it stays true                                              |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `en-gossip.js` `gossip.intro` (+ `hi-gossip.js`)                                  | Short anonymous posts from verified students at your college.    | Gossip is locked to verified students (D1)                     |
| `en-events.js` `events.card.going` (+ Hindi), host rules                          | {count} verified students going; hosts must be verified students | Events locked to verified students                             |
| `en-radar.js` `radar.intro.lead`, "Any verified student who allows it…" (+ Hindi) | Radar shows verified students around you…                        | Radar locked to verified students                              |
| `en-search.js` discoverability texts (+ Hindi)                                    | Verified students of your college can find you.                  | People Search locked to verified students                      |
| `en.js` `clubAccess.notEligible`, `en-college.js` club texts                      | Club access is for current, verified students.                   | Clubs locked to verified students                              |
| `en.js` `settings.privacy.whoCanSee.mine`, only-my-college texts                  | Only students from my college                                    | A claimed college never counts (server rule, A3)               |
| `en.js` `student.*` (new)                                                         | For verified students; Only show verified students               | New Phase 30 texts, accurate by construction                   |
| `privacy-notice.js` "Vouch is only for students aged 18 or over"                  | 18+ only                                                         | Every route checks age (face route also by a person if unsure) |
| Landing "College email verified" mock badge                                       | A badge on a college-email profile                               | Still the badge of a college-email account                     |

## How to apply

1. After legal sign-off, change rows 1–10 in one commit (English + reviewed Hindi), together
   with the notice version (row 11) and store labels (row 12).
2. Owner checks the live store listings (row 13).
3. Only then turn on `FACE_SIGNUP_ENABLED` / `auth.face_signup.v1`.
