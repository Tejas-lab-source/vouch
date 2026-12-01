# Phase 15B — Club Feed: Completion Report

- **Branch:** `claude/lucid-rubin-foq2uj` (from `main` at `2945e0c`). PR: "Phase 15B — Club Feed".
- **Plan:** `docs/phases/PHASE-15B.md`; approval and stage log in `docs/PROGRESS.md`.
- **ADRs:** 0040 (media purpose), 0041 (report targets), 0042 (shared text rules), 0043 (clubs
  and access), 0044 (posts, moderation, anonymity), 0045 (feed), 0046 (guidelines and notice),
  0047 (route splitting).
- **Runbook:** `docs/runbooks/club-feed.md` (the `club.feed` flag: test-account allowlist, turn
  on for everyone, turn off).

STOP: waiting for "Approved: Phase 15B complete".

## 1. What was built

| Stage                  | What                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Extension points    | Media upload purposes; reports on posts and clubs (new routes, pipelines owned by safety); shared text rules with a feed profile; lazy routes with idle prefetch of chat, onboarding and the realtime client (D5); ImageGrid on web and mobile                                                                                   |
| 1. Clubs module        | Clubs, access requests (same college, one open request, Turnstile, rate limits, https links), sealed proof and coordinator (staff-only, logged, deleted 30 days after the decision), grants (max 3 posters, 12 months, reminder 30 days before, end on graduation lapse, ban, deletion, admin revoke); the `club.feed` flag (D1) |
| 2. Posts               | Events and updates (2,000 characters, 0–6 images, https links shown with their domain), checks, first 3 posts reviewed, edits with full history (D8), 5 posts per club per day, no poster identity anywhere users look, deleted posts kept for `LEGAL_RETENTION_DAYS` unless a legal hold applies, lawful `clubs` scope          |
| 3. Feed and clients    | Feed API (pinned → upcoming events → updates, filters, cursor pages, per-viewer cache); club pages; Interested and saved; Hide this club; share links; report post and club; web and mobile Feed tab (Discover, Feed, Matches, Chats, Profile); Get club access, request form and status; poster tools                           |
| 4. Admin panels        | Club access requests (with a logged evidence view), posts to review, all club posts (hide, remove, pin, history), clubs, posters, reports on posts and clubs; Post as Vouch                                                                                                                                                      |
| 5. Legal and hardening | Club posting guidelines (versioned), privacy notice `2026-12-draft-2` as the default, asked again at the next sign-in (D10); hardening and abuse tests; mutation check (15/15); web e2e; k6 feed scenario; clean clone; screenshots                                                                                              |

**Numbers:**

- **Endpoints:** 96 → **135**. **Events:** 26 → **30**. `contracts:diff` is additive
  against `main`.
- **API tests:** 86 files, 626 passing at Stage 4; Stage 5 adds `club-hardening` (6) and
  `club-rules` (7). Final run: see section 6.
- **Web initial JS (gzipped):**
  - **181.6 KB** before Stage 0;
  - **157.0 KB** after Stage 0 (route splitting);
  - **162.7 KB** at the end (the club strings and hooks; the notice text stays lazy).
  - The budget is 200 KB.
- **Time to open Chats after app load (D5): no regression**, medians in ms
  (`docs/performance/phase-15b-chats.md`, 5 runs each):

  | Network                   | Step                      | Before | After |
  | ------------------------- | ------------------------- | ------ | ----- |
  | Local                     | First screen after reload | 58     | 62    |
  | Local                     | Open Chats at once        | 118    | 84    |
  | Local                     | Open Chats after 2 s idle | 57     | 59    |
  | Local                     | Open the conversation     | 119    | 120   |
  | 100 ms latency, 10 Mbit/s | First screen after reload | 320    | 313   |
  | 100 ms latency, 10 Mbit/s | Open Chats at once        | 223    | 229   |
  | 100 ms latency, 10 Mbit/s | Open Chats after 2 s idle | 206    | 205   |
  | 100 ms latency, 10 Mbit/s | Open the conversation     | 203    | 212   |

  Every difference is within the run-to-run spread (about ±40 ms locally, ±10 ms on the slow
  network).

## 2. Feature checklist

✅ done and tested · 🔑 done, needs keys for the real provider · ⛔ blocked

### Owner answers

| #   | Decision                                                                        | Status | Test                                                                                       |
| --- | ------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| D1  | Flag on in staging, off in production; production allowlist by public id        | ✅     | `club-feed` "the club.feed flag decides; a users rule allowlists test accounts"; runbook   |
| D2  | Coordinator checked by hand, no automatic email                                 | ✅     | `club-access` (sealed, staff-only, logged)                                                 |
| D3  | Report category `scam`                                                          | ✅     | contracts fixtures; `club-posts` reports                                                   |
| D4  | 3 global pins + 3 per college                                                   | ✅     | `club-admin` "pins: at most 3…", "a college pin shows only to that college"                |
| D5  | Lazy chat, onboarding, realtime; idle prefetch; Chats not slower                | ✅     | `perf.spec.js` (`E2E_PERF=1`), bundle budget, `realtime` lazy tests                        |
| D6  | Proof: images only, sealed, never sent to Rekognition                           | ✅     | `media-purpose`, `club-access`                                                             |
| D7  | Co-posters anonymous to each other                                              | ✅     | `club-posts` "no response a user or moderator sees names the poster"                       |
| D8  | An edit needing review hides the post                                           | ✅     | `club-posts` "edits keep every version…"                                                   |
| D9  | Grievance form accepts post and club links                                      | ✅     | the form's link field (up to 300 characters) now names posts and clubs; no contract change |
| D10 | Notice `2026-12-draft-2` default; beta consents asked again at the next sign-in | ✅     | `club-hardening` "a new privacy notice is asked for once…"; `NoticeConsentGate` web/mobile |

### Brief, feature by feature

| Feature                                                                                  | Status                    | Test                                                                                |
| ---------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| Media purpose, report targets, shared text rules, lazy bundle, ImageGrid (Stage 0)       | ✅                        | `media-purpose`, `text-safety.test.js`, realtime and ImageGrid tests                |
| Clubs, access requests, grants, max 3 posters, one open request, same college only       | ✅                        | `club-access`                                                                       |
| Turnstile on requests                                                                    | 🔑                        | dev captcha in tests (`bad-captcha` refused); real needs `TURNSTILE_SECRET_KEY`     |
| Rate limits on requests and toggles                                                      | ✅                        | `club-hardening` (requests per day, Interested per hour)                            |
| Proof sealed, deleted 30 days after the decision (and at once on deletion)               | ✅                        | `club-access`                                                                       |
| Grants end on graduation, ban, deletion, 12 months (reminder), admin revoke              | ✅                        | `club-access`, `club-hardening` (revoked poster)                                    |
| Posts: 2,000 characters, 0–6 images, event details, feed text checks                     | ✅                        | `club-posts`, contracts fixtures                                                    |
| First 3 posts pre-moderated; image checks publish or reject                              | ✅                        | `club-posts`, `club-rules`                                                          |
| Edit history; 5 posts per club per day                                                   | ✅                        | `club-posts`                                                                        |
| PRIVACY: no poster identity in feed, club or post responses; staff-only history          | ✅                        | `club-posts`, `club-feed`, `club-admin`; web `club-post.test.jsx`                   |
| Events archive after they end (club page "Past")                                         | ✅                        | `club-feed`                                                                         |
| Deleted posts kept hidden for `LEGAL_RETENTION_DAYS` unless a legal hold                 | ✅                        | `club-posts` "deleted posts are erased after the legal period unless a legal hold…" |
| Lawful export `clubs` scope                                                              | ✅                        | `club-posts` "the lawful clubs scope returns every version"                         |
| Feed tab order Discover, Feed, Matches, Chats, Profile                                   | ✅                        | web `App.test.jsx`, mobile `registry.test.js`                                       |
| Feed order pinned → upcoming → updates; filters; cursor; cache                           | ✅                        | `club-feed` (8 tests, including the cache)                                          |
| Club page; Interested and saved; share link; Hide this club                              | ✅                        | `club-feed`; features-core `clubs.test.jsx`                                         |
| Report post and club (disable first for NCII and impersonation)                          | ✅                        | `club-posts`; web e2e `club-feed.spec.js`                                           |
| Account "Get club access" row, request form, status screen                               | ✅                        | web `App.test.jsx` (settings row by flag); web e2e                                  |
| Poster tools (composer, the club's posts with status and staff reasons)                  | ✅                        | web e2e; `club-posts`                                                               |
| Push for my own outcomes                                                                 | ✅ (dev) / 🔑 (real)      | `club-access`, `club-posts` (captured pushes); real needs Expo push credentials     |
| Email for my own outcomes                                                                | ✅ (dev) / 🔑 (real)      | `club-access` (captured notice); real needs `RESEND_API_KEY`, `EMAIL_FROM`          |
| No comments, no messages, no follower counts                                             | ✅                        | contracts (no such fields; strict schemas), web `club-post.test.jsx`                |
| Admin panels: requests, post review, posts, clubs, posters, content reports; all audited | ✅                        | `club-admin`, `admin.integration` (panel list); web e2e (admin approves twice)      |
| Post as Vouch                                                                            | ✅                        | `club-admin`                                                                        |
| Versioned club posting guidelines                                                        | ✅                        | `club-guidelines.test.js`; `club-access` (old version refused)                      |
| Privacy notice `2026-12-draft-2`                                                         | ✅                        | `privacy-notice.test.js`, `privacy.integration`, `club-hardening`                   |
| Authz and abuse tests                                                                    | ✅                        | `security.integration` (every route), `club-hardening`                              |
| Mutation additions                                                                       | ✅                        | `scripts/mutation-check.js`: 15/15 killed (5 new club mutants)                      |
| Clean clone                                                                              | ✅                        | section 6                                                                           |
| Web e2e: request → approve → post → feed → report → disabled                             | ✅                        | `apps/web/e2e/club-feed.spec.js` (passed locally, 18.8 s)                           |
| k6 feed scenario                                                                         | ✅ written / not run here | `load/k6/feed.js`; needs the Docker load stack (`load/run.sh`)                      |
| Before and after screenshots                                                             | ✅                        | section 5                                                                           |

**Blocked: none.**

## 3. Owner checks

1. **Staging (flag on):** open the Feed tab, ask for club access, approve it in the admin
   console, post, approve the post, see it in the feed, report it.
2. **Production (flag off):** follow `docs/runbooks/club-feed.md` to add your test accounts'
   public ids to the `club.feed` flag; only they see the Feed tab.
3. **Keys** (as in Phase 15A, never pasted in chat): `TURNSTILE_SECRET_KEY` (real bot check),
   `RESEND_API_KEY` and `EMAIL_FROM` (outcome emails), Expo push credentials (outcome pushes).
4. **Lawyer:** the club posting guidelines `2026-12-draft` and privacy notice `2026-12-draft-2`
   (both marked drafts), and the retention of club posts (`LEGAL_RETENTION_DAYS`).

## 4. Decisions taken without the owner (most secure, private and simple)

1. **Flag key `club.feed`, not `clubFeed`:** flag keys must be lowercase. `GET /v1/config`
   reports `flags["club.feed"]`. The plan's extra config fields were not added, because a new
   field on a strict response would break older clients (ADR 0045).
2. **Clubs depends on safety** (for pipeline order only); safety never depends on clubs (ADR
   0044).
3. **A deletion under a legal hold** (`user.erasure_deferred`) only ends club access; erasure
   waits for `user.deleted`. Stage 1 had erased on it; fixed in Stage 2.
4. **Account deletion erases authorship:** posts stay as the club's posts, but the author and
   editor ids become the "erased" id (ADR 0044).
5. **Any poster of a club may edit or delete the club's posts** (they are the club's); every
   version records who did it.
6. **Moderators review without seeing who posted:** the history (who wrote what) is admin-only
   and audited. Removing posts and pinning are admin-only.
7. **Post as Vouch has no images** in this phase: media uploads belong to user accounts, and
   staff accounts are not users.
8. **Admin route names:** visibility toggles are `POST …/visibility` (clubs and posts),
   removal is `POST /v1/admin/posts/{id}/removal`, unpin is `POST …/unpin` and revoke is
   `POST /v1/admin/club-posters/{id}/revoke`. All are POSTs with bodies, so the admin console's
   generic actions work, and all are audited.
9. **Mobile poster tools** create and delete posts; editing is on the web (the same API).
10. **The feed cache** is per viewer for 30 s. My own Interested and Hide changes show at once;
    a staff hide or removal can take up to 30 s to leave someone's cached feed. Shared links
    and club pages are not cached.
11. **Shortener bug fixed:** a configured shortener list used to replace the built-in list
    (`bit.ly` passed); it now adds to it. Tested and covered by a mutant.

## 5. Screenshots

| Before                                                               | After                                                                         |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ![Four tabs, no Feed](assets/phase12-web-deck.png)                   | ![The Feed tab, second; a club post](assets/phase15b-web-feed.png)            |
| ![Settings before club access](assets/phase13-web-settings-dark.png) | ![Get club access: the request form](assets/phase15b-web-club-access.png)     |
| ![Admin console: user reports](assets/phase13-admin-report.png)      | ![Admin console: club posts to review](assets/phase15b-admin-post-review.png) |

## 6. Verification

- **CI:** green on the Stage 0, 1, 2 and 3 commits and on the final commit (`a944c12`, all
  five jobs).
  - The Stage 4 and early Stage 5 commits failed in the web e2e job: an old selector also
    matched the new reports panel, the sign-up test expected the previous notice version, a
    test name clashed with another spec, and an accessibility check ran during a button
    transition.
  - All of these are test fixes, made in later commits; no app code changed for them.
- **Clean clone:** a fresh clone of the branch installed (`pnpm install --frozen-lockfile`),
  and lint, typecheck, format, boundaries, the secrets scan, the contracts check and the
  package tests passed (details in the PR description).
- **Full API suite:** 88 files, 639 passing (2 skipped), on the final code.
- **Web e2e:** all 18 Playwright tests pass locally and in CI, including `club-feed.spec.js`.
- **Mutation check:** 15/15 killed (`node scripts/mutation-check.js` in `apps/api`).
- **Phase 15 stays paused.**
