# Phase 19 completion report: Gossip ☕ (flag off)

Status: **Report sent.** Branch `claude/phase-19-gossip`. Not merged to `main`. `gossip.v1` is **off by default and off in production** (`render.yaml`: `GOSSIP_ENABLED=false`).

## What was built

- **Backend** (`apps/api/src/modules/gossip`): own DB role, expand-only migrations, a published view for names (`profiles.gossip_names_v`), consent with its own text version (`GOSSIP_CONSENT_VERSION`), posts, reactions, weighted reports, nicknames (global list, per-college switch, nightly collision check), a versioned blocklist, retention and legal holds, expiry, purge, re-scan, user-deletion, ban and restriction consumers, metrics and a Grafana dashboard with three alerts.
- **Moderation, fail closed.** Layer 1 identity filter (names at the college, common Indian names, "Mr. X", phones, emails, handles, links, roll numbers, rooms), Layer 1b blocklist (English, Hindi, Hinglish, Devanagari; leetspeak, spacing, repeats), Layer 2 OpenAI `omni-moderation-latest` behind an adapter (fake adapter in dev, test and CI), Layer 3 human review. A post goes `live` only after all three pass or a moderator approves; a database CHECK enforces it. Provider errors, timeouts, 429, quota, malformed answers, or missing data hold the post. The API refuses to start in production with the flag on and the fake provider or no `OPENAI_API_KEY`.
- **Routing.** Self-harm and sexual violence show a support screen (numbers from config, none hard-coded); threats go to an urgent queue with a legal hold and an admin email; hate and harassment say "This breaks community rules"; identity blocks name the rule only. Three blocked posts in 24 hours restrict Gossip through the Phase 18 mechanism.
- **Anonymity.** `author_id` is returned by no user-facing path; reactions are anonymous; staff reveal an author only through an admin-only, audited action (`platform.pii_access_log` plus the audit log). Gossip routes write no request logs, bodies or validation values; Sentry is scrubbed; only the post text goes to OpenAI.
- **Clients.** Shared hooks (`packages/features-core/src/gossip`), strings (`packages/i18n`), web tab and pages, club-feed cards labelled "☕ Gossip", settings row, mobile tab and screens, admin panels (`gossip.urgent`, `gossip.review`, `gossip.reported`, `gossip.nicknames`, `gossip.blocklist`).
- **Docs.** ADRs 0072 to 0078 (with "as built" notes on 0076 and 0077), module README, `docs/runbooks/gossip.md`, `docs/legal/gossip-legal-drafts.md` (all marked DRAFT, pending lawyer review), ARCHITECTURE section 15B, design-system section, OPERATIONS alert anchors, ROADMAP and PROGRESS.

## Test counts

| Suite                                                      | Result                                                |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| API, whole suite (vitest, run before the last two commits) | 1005 passed, 13 skipped                               |
| API, Gossip folder plus safety cases (re-run at the end)   | 118 passed                                            |
| Contracts                                                  | 1322 passed                                           |
| features-core / i18n                                       | 77 / 25 passed                                        |
| Web unit / mobile unit                                     | 14 / 16 passed                                        |
| Web e2e (Playwright, real API, fake adapter)               | new `gossip.spec.js` passed locally; full suite in CI |
| typecheck, lint (`--max-warnings 0`), prettier, boundaries | clean                                                 |
| `contracts:check` / `contracts:diff`                       | up to date / no breaking change                       |
| Mobile bundle (`expo export`)                              | builds                                                |

## Red team and false positives

- **Red-team corpus** (English, Hindi, Hinglish, Devanagari, leetspeak, spaced, dotted, repeated letters): 358 variants. **0 reach `live`** through the two synchronous layers, and an end-to-end run through the real API and worker published **0 of 73**.
- **Safe corpus**: **0 of 180 blocked or held (0.00% false positives)**; an end-to-end sample went live 25 of 25. The tuned thresholds are only as good as these corpora: they were built and tuned by the same author, so treat the 0% as a lower bound and expect real posts to be held more often (held posts go to a human).

## Load test (k6, 300 students, 90 s, one box, fake adapter)

No errors in 6,238 requests. p95: Gossip list 11.9 ms, club feed with Gossip 13.2 ms, reaction 12.1 ms, live check 11.7 ms, create post 15.4 ms (p99 under 35 ms). 181 posts all went live through the worker; 893 reactions; outbox empty. This is a light run, not a capacity test; no 20,000-student run was made. `load/run-gossip.sh`, `load/k6/gossip.js`.

## Bug found and fixed on the way (not Gossip's)

The load run showed a dead-lettered `safety.slaTick` job. The Radar review-queue gauge from Phase 18 called `restrictions.pendingReviewCount`, which had been placed on the bans store, so the job threw every five minutes and the gauge never updated (this exists on `main`). It is moved to the right store and a test covers it, because Gossip restrictions use the same queue.

## Assumptions (decisions I made, all reversible)

1. The Gossip consent is separate (`GOSSIP_CONSENT_VERSION`); `PRIVACY_NOTICE_VERSION` is untouched.
2. Safer choice on every ambiguity: a short blocklist term (under 8 letters) matches whole words only; honorific plus unknown word ("Mr. Sharma") holds; common first names block when 4 or more letters and not ambiguous, otherwise hold; a one-edit match to a real student at the college blocks.
3. Drugs-type model flags only ever hold, never block outright.
4. Posts live 7 days, are purged 30 days after expiry; blocked rows are kept 30 days for the repeat-offender count and legal retention; threats, reported and removed posts are kept under a legal hold. All configurable.
5. Held posts are not retried; a moderator decides. Posts stuck `pending` for 15 minutes are held.
6. The web feed shows Gossip cards after the second club post; the mobile feed is unchanged and Gossip is read in its own tab.
7. Nicknames and blocklist terms are created through the admin API (the generic panels have no create form); edits start a re-scan.
8. The tab name comes from `GOSSIP_DISPLAY_NAME`; the web and mobile tab label uses it; the DRAFT consent line is shown in English only (Hindi strings are partial across the app).
9. Test settings (no cooldown, 0-day account age, 50 posts a day, high rate limits) apply only in the test harness, the e2e stack and the load script.
10. The e2e stack and load script set `GOSSIP_ENABLED=true` with the fake adapter; production cannot (the guard refuses).

## Known limitations and residual risks

- Anonymity is to students only; Vouch can identify authors and may be compelled to. Re-identification by writing style or by content about a small group is possible; the filters reduce, not remove, it.
- A determined user can still dodge the text filters (new slang, other languages, images of text are not allowed but code words are). Layer 3 and reports are the backstop, and moderator coverage is a real operating cost.
- The OpenAI moderation model's scores for Hinglish and Devanagari are unmeasured here (the tests use the fake adapter and fixtures). Expect more false holds and some misses on code-mixed text until tuned with real traffic.
- Real names are checked against students in the system; people not on Vouch can be named. The common-names list is a bundled sample, not exhaustive.
- Mobile screens were bundle-checked and statically tested, but not run on a device. The mobile report sheet and composer have no component render tests (the mobile test setup does not render React Native).
- Hindi strings for Gossip are not written. Legal texts are drafts.
- Only a light load test was run.

## What you must do before turning `gossip.v1` on

1. Put a real `OPENAI_API_KEY` in Render, with `TEXT_MODERATION_PROVIDER=openai`.
2. Have a lawyer review `docs/legal/gossip-legal-drafts.md` and the consent text; publish the guidelines and terms; decide whether to update the privacy notice.
3. Fill in the helpline numbers and committees (`GOSSIP_SUPPORT_SELF_HARM_JSON`, `GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON`, `GOSSIP_SAFETY_HELP_URL`), a real `SUPPORT_EMAIL` and `ADMIN_ALERT_EMAIL`.
4. Arrange moderator coverage (urgent and review queues daily, an admin for reveals, a weekend plan).
5. Review the seeded nicknames and blocklist with a Hindi and Hinglish reader; set college roll patterns.
6. Run a beta on one college through a `gossip.v1` allowlist, watch the Gossip dashboard and the three alerts for a week, keep the kill switch ready, and widen only after you approve.
