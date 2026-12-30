# "Verified students only" claims — inventory and replacements (Phase 30, correction A4)

> **Launch blocker.** Every claim marked **Becomes false** must be replaced (English and Hindi)
> in the same release that turns phone + face sign-up on (`auth.face_signup.v1`). The current
> texts stay while the flag is off, because today they are true: every account joins with a
> college email or a student ID. Replacements are prepared below; Hindi replacements need a
> native speaker's review. App-side safeguards are already built: "Only show verified students"
> (off by default), the one-time notice with that switch before a student sees any face-verified
> account, the "Face verified" badge and no college chip on face accounts.

## Status (Phase 32, ADR 0145): rows 1–11 and 14 applied

Phase 32 applied rows 1–10 and 14 (English and Hindi drafts) with wording that is **true both
before and after** face sign-up is switched on: it lists the three checks (college email, student
ID, live face check) and offers the face route "where it is offered", so nothing becomes false when
the flag changes. Row 11 is the new notice version `2026-12-draft-5` (shipped, not the default).
Face sign-up cannot open until `PRIVACY_NOTICE_VERSION` names it (`privacy_notice` block). Rows 12
(store labels) and 13 (store listings) remain the owner's. Guarded by
`packages/i18n/test/claims.test.js`. The Hindi texts still need a native speaker's review, and
the notice still needs a lawyer's review (see `privacy-notice-face-signup-draft.md`).

Searched: `packages/i18n/src` (all English and Hindi catalogs), `packages/i18n/src/privacy-notice.js`,
`apps/landing/index.html`, `apps/web/index.html`, `apps/mobile/app.json`, `docs/store/`.

## Wording rules for every replacement (owner fix 4)

- **Say what was checked.** Never use "verified" on its own for every member. A college email or
  an approved student ID shows that someone is a **student** of a college. A live face check
  shows only that the account belongs to a **real, live person** with **one account per face**.
- **A face check never proves student status.** No replacement may say or suggest that every
  member, or a face-verified member, is a verified student.
- Use the badge names the app shows: "College verified" (college email), "ID verified" (student
  ID) and "Face verified" (live face check, college not confirmed).
- The Hindi drafts follow the same rules and still need a native speaker's review. Nothing here
  is published until legal sign-off (see "How to apply").

## Two modes (Phase 31, ADR 0144)

With `FACE_SIGNUP_PHONE_REQUIRED=false` (the free plan today) a face sign-up has **no phone
step**. Replacements that mention a phone (rows 5 and 9) then use the "phone step off" wording in
the table at the end of this file. Every other replacement is the same in both modes. Not
published; the same legal sign-off applies.

## Becomes false when face sign-up is on (replace)

| #   | Where                                                                                                            | Current text                                                                                                               | Replacement (English)                                                                                                                                                                                                                                                      | Replacement (Hindi, NEEDS REVIEW)                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | `en.js` `app.tagline` (web + mobile)                                                                             | Dating for verified college students.                                                                                      | Dating for college life. Every account is checked: college email, student ID or a live face check.                                                                                                                                                                         | कॉलेज लाइफ़ के लिए डेटिंग। हर अकाउंट की जाँच होती है: कॉलेज ईमेल, स्टूडेंट आईडी या लाइव फ़ेस चेक से।                            |
| 2   | `en.js` `brand.audience`                                                                                         | Only for verified college students in India                                                                                | Made for college life in India. Students are verified by college email or student ID; other members by a live face check.                                                                                                                                                  | भारत की कॉलेज लाइफ़ के लिए। छात्रों की पुष्टि कॉलेज ईमेल या स्टूडेंट आईडी से होती है; बाकी सदस्यों की जाँच लाइव फ़ेस चेक से होती है। |
| 3   | `apps/web/index.html` meta description                                                                           | Vouch — dating for verified college students.                                                                              | Vouch — dating for college life. Every account is checked by college email, student ID or a live face check.                                                                                                                                                               | (English only)                                                                                                |
| 4   | `apps/landing/index.html` `<title>` and `og:title`                                                               | Vouch — dating for verified college students                                                                               | Vouch — dating for college life                                                                                                                                                                                                                                            | (English only)                                                                                                |
| 5   | `apps/landing/index.html` meta description                                                                       | Vouch is a dating app only for verified college students. Sign in with your college email, meet people from your campus, … | Vouch is a dating app for college life. Students join with their college email. No college email? Join with your phone and a live face check; your profile then says "Face verified", not student.                                                                         | (English only)                                                                                                |
| 6   | `apps/landing/index.html` `og:description`                                                                       | … Only verified students.                                                                                                  | … Every account is checked: college email, student ID or a live face check.                                                                                                                                                                                                | (English only)                                                                                                |
| 7   | `apps/landing/index.html` hero ("with verified students from your campus")                                       | … with verified students from your campus.                                                                                 | … with people from around your campus. The "College verified" and "ID verified" badges show who is a verified student.                                                                                                                                                     | (English only)                                                                                                |
| 8   | `apps/landing/index.html` "Real students only" card                                                              | Real students only — Every account is verified with a college email. No fake profiles from outside.                        | Real people, checked — Students are verified with a college email or a student ID ("College verified", "ID verified"). Members without one pass a live face check that shows a real person with one account per face ("Face verified"); it does not confirm their college. | (English only)                                                                                                |
| 9   | `apps/landing/index.html` FAQ "Who can join?"                                                                    | Students aged 18 or older at a college on Vouch, using their official college email.                                       | Anyone aged 18 or older. Students join with their official college email. Without one, you can join with your phone and a live face check: you are shown as "Face verified", and you become a verified student only after a moderator approves your student ID.            | (English only)                                                                                                |
| 10  | `apps/landing/index.html` footer                                                                                 | Dating and campus life for verified college students in India.                                                             | Dating and campus life in India.                                                                                                                                                                                                                                           | (English only)                                                                                                |
| 11  | `privacy-notice.js` (draft-4) "If you do not have a college email, you can verify with your student ID instead…" | describes the student-ID route only                                                                                        | See `docs/legal/privacy-notice-face-signup-draft.md` section 1                                                                                                                                                                                                             | Prepared from the approved English text                                                                       |
| 12  | `docs/store/privacy-labels.md`                                                                                   | no phone number or biometric entries                                                                                       | Add Phone Number and Biometric entries (draft section 7)                                                                                                                                                                                                                   | —                                                                                                             |
| 13  | Store listings (App Store / Play) — not in the repo                                                              | **[owner to check]** any "only verified college students" wording                                                          | Same as #1 / #2                                                                                                                                                                                                                                                            | Same as #1 / #2                                                                                               |
| 14  | `privacy-notice.js` (+ Hindi) "Vouch is only for students aged 18 or over."                                      | Vouch is only for students aged 18 or over. …                                                                              | Vouch is only for people aged 18 or over. … (the rest unchanged)                                                                                                                                                                                                           | Prepared from the approved English text                                                                       |

## Stays true (no change)

These describe features that only verified students can use (face accounts are locked out by the
server and see "Upload student ID"), or describe verified students explicitly:

| Where                                                                             | Text                                                             | Why it stays true                                |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------ |
| `en-gossip.js` `gossip.intro` (+ `hi-gossip.js`)                                  | Short anonymous posts from verified students at your college.    | Gossip is locked to verified students (D1)       |
| `en-events.js` `events.card.going` (+ Hindi), host rules                          | {count} verified students going; hosts must be verified students | Events locked to verified students               |
| `en-radar.js` `radar.intro.lead`, "Any verified student who allows it…" (+ Hindi) | Radar shows verified students around you…                        | Radar locked to verified students                |
| `en-search.js` discoverability texts (+ Hindi)                                    | Verified students of your college can find you.                  | People Search locked to verified students        |
| `en.js` `clubAccess.notEligible`, `en-college.js` club texts                      | Club access is for current, verified students.                   | Clubs locked to verified students                |
| `en.js` `settings.privacy.whoCanSee.mine`, only-my-college texts                  | Only students from my college                                    | A claimed college never counts (server rule, A3) |
| `en.js` `student.*` (new)                                                         | For verified students; Only show verified students               | New Phase 30 texts, accurate by construction     |
| Landing "College email verified" mock badge                                       | A badge on a college-email profile                               | Still the badge of a college-email account       |

## Rows that differ when the phone step is off

| #   | Replacement (English), phone step off                                                                                                                                                                                                            | Hindi                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| 5   | Vouch is a dating app for college life. Students join with their college email. No college email? Join with a live face check; your profile then says "Face verified", not student.                                                              | (English only)                                |
| 9   | Anyone aged 18 or older. Students join with their official college email. Without one, you can join with a live face check: you are shown as "Face verified", and you become a verified student only after a moderator approves your student ID. | (English only)                                |
| app | `auth.face.switchNoPhone` (sign-in button): "No college email? Sign up with a face check"                                                                                                                                                        | `hi-face.js` prepared; native review required |

## How to apply

1. After legal sign-off, change rows 1–10 and 14 in one commit, using the wording for the mode
   production runs in (phone step on or off, see above) (English + reviewed Hindi),
   together with the notice version (row 11) and store labels (row 12). Check every changed
   text against the wording rules above.
2. Owner checks the live store listings (row 13).
3. Only then turn on `FACE_SIGNUP_ENABLED` / `auth.face_signup.v1`.
