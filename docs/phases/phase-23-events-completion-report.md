# Phase 23 — Events: completion report

Status: **Report sent** (all three flags off; pull request open, not merged).

## What was built

A new `events` module (own DB role, expand-only migrations, additive contracts) with three tiers behind three flags:

- `events.v1` — low-risk events (chai/coffee meetups, sports, study groups, club nights at licensed venues…).
- `events.private_venues` — house/farmhouse parties. Always held for admin review; the address is sealed.
- `events.trips` — day and weekend trips. Always held for admin review.

**Hosts.** Application with probation (first N events need review), account-age and good-standing checks, student-host and organiser kinds, Host Agreement (draft), daily create caps, restriction and ban handling that cancels open events.

**Events.** Moderation is fail-closed (a scan outage holds the event). Approval routing by tier, women-only events, college-only audience, display-only money (Vouch never processes or refunds payments), edit-triggers-review, cancel with notifications.

**Joining.** Request → host approves (single or bulk) or waitlist; safety tips shown before the first request; hide-me from the attendee list; leaving and removal; attendance marking; 1–5 rating of host after the event (7-day window).

**Sealed private address.** Stored encrypted (pii-crypto). Only `GET /v1/events/{id}/address` returns it, only to the host or an approved guest, only from 3 h before start to 6 h after end, `Cache-Control: no-store`, every access logged. Events routes are excluded from request logging. Purged 48 h after the event ends.

**Safety.** Report an event or a person (existing safety module), block/ban visibility rules, share-my-plan text, emergency contacts, trusted contact preserved in settings, hide-from-feed setting.

**Discovery.** Events list with city/locality/category/cost/date/section filters, "my events" (going/requested/hosting/past), event cards in the club feed, tab on web and mobile.

**Ops.** Metrics, Grafana dashboard, alerts, runbook (`docs/runbooks/events.md`), retention jobs, reminder job, k6 script (`load/k6/events.js`), admin panels (approval queue, hosts, localities) through the generic admin panel framework.

**Clients.** features-core hooks, web and mobile screens (browse, detail, create/edit, host apply, manage, settings, report), English and Hindi strings.

## Tests

| Suite                                                                     | Result                                                                                                                     |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| API (full suite)                                                          | 1280 passed, 13 skipped (the deletion-scenario failure was a missing consistency grant, fixed in migration 20261223100400) |
| Events API integration (flow, safety, flags, feed, perf)                  | all passing                                                                                                                |
| features-core                                                             | 107 passed                                                                                                                 |
| Web component                                                             | 32 passed                                                                                                                  |
| Mobile component                                                          | 33 passed                                                                                                                  |
| Admin                                                                     | 11 passed                                                                                                                  |
| Playwright `events.spec.js` (flags on) incl. private-venue flow           | 2 passed                                                                                                                   |
| typecheck (api, web, mobile), lint, prettier, boundaries, contracts:check | clean                                                                                                                      |

**Address privacy (verified, API and browser):** the address is absent from every list, detail, card, join, feed, notification, export and log response; present only in the address route inside the window for host/approved guest; strangers, requested-only guests, blocked users and out-of-window calls get no address; the e2e test scans every non-address `/v1/events*` response the guest's browser received and the database (clear text absent, access-log row present).

**Approval routing (verified):** low-risk events go live after a clean scan (after probation); private-venue and trip events always go to the admin queue (high-risk first); a moderation outage holds events instead of publishing; an edit of a live event returns it to review.

**Performance:** events feed p95 **33.6 ms** (p50 18, p99 48, 300 requests, 40 events, 4 viewers; target 500 ms). `load/k6/events.js` is provided for a staging run.

## Assumptions

Chosen on the safer/more private side:

- All three flags off in code defaults and `render.yaml`; `PRIVACY_NOTICE_VERSION` not bumped; legal text is "DRAFT — pending lawyer review".
- Private-venue and trip events always require admin approval, with no probation shortcut.
- Cover images and organiser documents are not uploadable yet; the API answers "not available yet" rather than accepting files.
- Conflicts are 409, forbidden actions 403; ambiguous states choose the more restrictive.
- The events UI uses in-page view state (no deep links) so event ids never appear in URLs or history.
- The feed shows only the viewer's college city unless a locality is chosen.
- Trusted contact is stored and preserved on settings save but has no editing UI yet.
- The web initial bundle was 207.7 KB gzipped with the Phase 23 strings, over the 200 KB budget. Hindi beyond the victim-help screen now loads on demand (`loadHindi()` in `@vouch/i18n`; the full `hi` catalog is imported from `src/hi.js`); initial JS is 198.2 KB. The Events settings row is also a lazy chunk.
- Missing production credentials are non-blocking (fakes in tests).

## Known limitations and residual risks

- Hindi strings need native-speaker review; legal drafts need lawyer review.
- No payment handling by design; hosts and guests settle between themselves.
- Cover/organiser document upload, deep links and calendar export are not built.
- k6 was not run against a real environment; in-process p95 only.
- Moderation quality depends on the shared text filters; novel phrasing can slip through (reports and admin review are the backstop).

## Before turning flags on (owner)

1. `events.v1`: native Hindi review; lawyer review of `docs/legal/events-legal-drafts.md` (Host Agreement, guidelines) and decide on a privacy-notice version bump; seed localities; run `load/k6/events.js` on staging; enable for an allowlist, watch the dashboard and alerts (`docs/runbooks/events.md`), then widen.
2. `events.private_venues`: staff rota for the approval queue (high-risk first); confirm address-purge job and access-log retention; legal sign-off on private-venue liability wording; enable only after `events.v1` is stable.
3. `events.trips`: organiser-document process decided (uploads are not built yet); legal review of trip terms; enable last.
