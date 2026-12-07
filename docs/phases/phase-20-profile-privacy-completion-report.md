# Phase 20 completion report: Private / Public Profiles (flag off)

Status: **Report sent.** Branch `claude/phase-20-profile-privacy`. Not merged. `profile.privacy.v1` is **off by default and off in production** (`render.yaml`: `PROFILE_PRIVACY_ENABLED=false`). `PRIVACY_NOTICE_VERSION` is unchanged.

## What was built

- **Data:** expand-only migration (mode, chosen-at, visible fields, cover, prompt snooze; photo location/target/face-match; `no_cover` hide reason; published view `profiles.visibility_v`). Existing users backfilled to `public`.
- **One access function** `profileViewFor/viewsFor` → `full | preview | none` (profile row + active matches + blocks + bans). Deck, card details, matches, chat, radar and the blocked list all call `getCardsFor(viewerId, …)`; staff paths use `getStaffCards`. `no-bypass.test.js` fails if any other module reads cards or the photo table.
- **Preview card:** first name, age, badge, college, one cover photo, owner-chosen fields, teaser "🔒 N more photos and details unlock when you match" (no field names). Reasons on preview cards are limited to generic kinds.
- **Cover rule:** must pass the face match against the verified template (`profiles.coverFaceCheck` pipeline, fail closed). No eligible cover → Private unavailable with the reason; cover lost later → auto-pick, else hidden (`no_cover`) and a push (`profile.cover_missing`, no photo data).
- **Private photos:** `private-photos/` under new keys, moved by idempotent job `profiles.photoVisibility` (+ `privacyTick`, `privacyNightly`), served only by presigned URLs (300 s), CDN purge on public→private. Photos count as hidden from the moment the target is private.
- **API:** `GET/PUT /v1/me/profile-privacy`, `POST …/prompt-dismissed`, `GET /v1/me/profile/preview`; additive card fields; admin user view shows mode and preview fields. Event `profile.privacy_changed.v1`. Contracts additive (`contracts:diff` clean).
- **Clients:** onboarding choice (nothing preselected, cannot finish without choosing), Settings → Privacy (mode, field checklist, eligible-only cover picker, "See as others see you"), preview card teaser, one-time prompt, photo refetch on expiry; web, mobile; English and Hindi (`hi-privacy.js`, for native review).
- **Ops:** metrics, Grafana dashboard `vouch-profile-privacy` and two alerts, `scripts/check-cdn-rules.js`, runbook `docs/runbooks/profile-privacy.md`, privacy notice draft (DRAFT, pending lawyer review), ADRs 0080–0086 with as-built notes.

## Tests

| Suite                                                                        | Result                                                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| API, whole suite                                                             | 1040 passed, 13 skipped                                                                                 |
| Phase 20 API tests                                                           | privacy integration 6, access matrix + leak invariant 7, move-job unit 5, bypass 3, CDN rules 3, perf 1 |
| Contracts / features-core / i18n                                             | 1365 / 77 / 26                                                                                          |
| Web unit / mobile unit                                                       | 20 / 20                                                                                                 |
| Web e2e `privacy.spec.js`                                                    | passed                                                                                                  |
| typecheck, lint (max-warnings 0), prettier, boundaries, contracts:check/diff | clean                                                                                                   |

**Access matrix** (stranger, unmatched, matched, self, staff, blocked; HTTP surfaces deck, matches, conversations, likes count, export; card API) and **leak invariant** (hidden bio, photo ids, keys, `private-photos`) pass. **Photo storage / move job:** new keys, old objects deleted, old public URL fails, signed URLs work for matches only and carry the 60 s test TTL, CDN purge called, retry and idempotency, hidden while pending, reverse path, nightly gauge.

## Latency (k6 not installable here; in-process equivalent, real Postgres/Redis/S3)

p95 card read: stranger mixed 3.3 ms, matched mixed 9.0 ms, `GET /v1/deck` over HTTP 24.5 ms; signing adds about 2.8 ms p95. Target 800 ms. A k6 script is provided (`load/k6/privacy.js`) but was **not run**.

## Metrics available

Private vs public share (`vouch_profile_privacy_profiles`), mode switches, move job moves/failures/lag, public-hidden photos, signed-URL rate, cards by variant, swipes and matches by mode. Alerts: public hidden photo, move-job dead letters.

## Assumptions

Flag gates choosing, not enforcement; NULL mode is treated as private; flag off → new profiles public. Privacy is part of onboarding step 12 (step count unchanged). Preview keeps `gender` (schema requires it). College-email users without a face template cannot choose Private until verified (safer). Fail closed on face provider errors; failed checks re-run after an hour. Cache entries are viewer-independent, so match/unmatch/block need no invalidation. Hidden counts are generic. Preview reasons limited to college/new/campus kinds. Existing users: public plus a 7-day-snoozable prompt.

## Known limitations and residual risks

- **Cannot choose Private at onboarding for college-email users** (no face template yet); the e2e therefore covers the Public path and the disabled-Private explanation. Private → preview → match → unmatch is covered by the integration tests, not by Playwright.
- Dealbreaker/filter inference remains (documented in ADR 0080 and the notice draft).
- Match and swipe rates by mode are counters, not conversion funnels.
- Gossip/Club Feed: Gossip reads only first names (`gossip_names_v`); no profile data is exposed there.
- Hindi strings and legal text are unreviewed.
- k6 not run; push/socket payloads checked by code review and the match consumer tests, not a dedicated socket scan.

## Before turning `profile.privacy.v1` on

1. Confirm the CDN rule: `node scripts/check-cdn-rules.js --cdn <prod cdn>` all 403.
2. R2 credentials can read/write/delete `private-photos/`; set `PROFILE_PRIVACY_CDN_PURGE_URL/_TOKEN`.
3. Face provider works in production.
4. Lawyer review of the notice draft and help text; then decide on `PRIVACY_NOTICE_VERSION`.
5. Native review of Hindi strings; enable for an allowlist first.
