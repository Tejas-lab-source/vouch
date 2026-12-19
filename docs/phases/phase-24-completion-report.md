# Phase 24 — Discovery clusters, college filter split, profile status, new sign-up: completion report

Status: **Awaiting owner approval** (Phase 27 Stage 1). An approval commit (`97bd341`, "Approved: Phase 24 complete"; PR #42 merged) exists and is kept in history; the owner asked to list this phase as awaiting approval until confirmed. All three flags are off.

Plan: `docs/phases/PHASE-24.md`. Decisions: ADRs 0113–0120. Owner decisions D1–D16 were approved in
the run request. Runbook: `docs/runbooks/discovery-clusters.md`.

## Stage 0 — main CI

Main was red for two reasons, and both are fixed in `31ddd15`:

1. **format:check failed** because `docs/design/screenshots/after/axe.json` is written by the
   design e2e and was not Prettier-formatted. The design spec now writes it through Prettier, and
   the committed file has been reformatted.
2. **The games e2e failed** for two separate reasons:
   - A real accessibility bug. The ghost "Report" button on a game card inside one's own (primary)
     chat bubble had too little contrast in the night look. It now uses the bubble's text colour,
     and the spec's axe check is the regression test.
   - The retry reused the first attempt's names, so the deck showed the old "Dev" and no match
     happened. Each attempt now uses its own names.

## What changed

| Change                                                                         | Summary                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Flag                                                      |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **B. College filter split** (D5, D14, ADR 0115)                                | `only_my_college` splits into `college_filter` (what I see) and `college_visibility` (who sees me). Both are backfilled from it. The rule is checked for both people, at build time and at read time. With visibility set to "my college", the filter is locked and cluster switching is off. The legacy `onlyMyCollege` write still works and sets both settings.                                                                                                                                                                                                                                   | data and rule always on; UI `discovery.college_filter.v1` |
| **A. Discovery clusters** (D1, D2, D4, D15, ADR 0113)                          | The home cluster is tied to the verified college. A separate, persistent discovery cluster can be chosen. Visiting works both ways and is labelled "Visiting from \<short name\>". The cluster list shows home first, never shows counts, and marks quiet clusters "Few people here yet" (not selectable below `DISCOVERY_CLUSTER_MIN_ACTIVE`). Switching is limited to `DISCOVERY_CLUSTER_SWITCH_PER_DAY`. Moving a college to another cluster takes its students along (`scripts/college-move.js` plus a job every 10 minutes). "Same campus" is given only when both people share a home cluster. | `discovery.clusters.v1` (fails closed to home)            |
| **Deck versioning** (ADR 0114)                                                 | Every settings change bumps `discovery_settings_version` and invalidates the deck. Deck writes are compare-and-set in Lua, so an older build can never overwrite a newer one. The read path also checks the version; a deck with the wrong version is treated as missing and the cold fallback serves.                                                                                                                                                                                                                                                                                               | always on                                                 |
| **C. profileState** (D3, D11, ADR 0117)                                        | Computed on the server: status (pending, active or hidden), completion as done ÷ 9 rounded down (photos in review don't count; optional fields listed separately), safe hidden reasons only (a report reads "under review"; deletion is never shown), and a one-time activation screen.                                                                                                                                                                                                                                                                                                              | always on (UI behind `onboarding.v2`)                     |
| **D. New sign-up and pending access** (D6–D8, D12, D16, ADRs 0116, 0118, 0119) | Sign-up asks for first name, date of birth, graduation year and consent, and shows "Verified as a \<college\> student" read-only. A pending user gets the hub (Discover's complete-profile screen, Profile, Settings, and read-only Club Feed, Gossip and Events). The server blocks deck cards, swipes, Search, Radar, Gossip posting and reacting, and Events joining. Activation is automatic on the first move to active and is never granted under 18. A user who falls back to pending keeps matches and chats.                                                                                | `onboarding.v2` (server gates always on)                  |
| **Rebuild triggers** (D9, ADR 0120)                                            | Edits to eligibility fields rebuild the deck at once. Ranking-only edits are coalesced for `DISCOVERY_REBUILD_DEBOUNCE_SECONDS`. `DESIGN.md` R1 is corrected to match.                                                                                                                                                                                                                                                                                                                                                                                                                               | always on                                                 |
| **Admin**                                                                      | User lookup shows the home and discovery clusters, the filter, the visibility and the activation time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                         |
| **Clients**                                                                    | Web and mobile: Discover header ("Discovering in \<cluster\> ▼", picker, college filter), status hub with progress, activation screen, "Who can see my profile" setting, visiting chip, sign-up first name, locked Search and Radar tabs for pending users. Strings in English and Hindi.                                                                                                                                                                                                                                                                                                            | per flag                                                  |
| **Ops**                                                                        | Metrics: `vouch_profile_funnel{stage}`, cluster switches, filter changes, auto-changes, stale discards, `vouch_deck_build_failures_total{reason}`, college syncs. Grafana dashboard `vouch-discovery-clusters`. Alerts `vouch-deck-stale-discards` and `vouch-deck-build-failures-after-switch`. Runbook. Draft privacy-notice text (pending lawyer review; `PRIVACY_NOTICE_VERSION` not bumped). Flags and tunables in `render.yaml`, `render.free.yaml` and `.env.example`.                                                                                                                        | —                                                         |

Not changed, as the request required: scoring weights, scorers, the ranker, taste and CF models,
arrangement logic, and Radar and Search cluster logic (D10).

## Verification

### Backfill (`apps/api/test/db/phase24-backfill.test.js`, run against real Postgres migrations)

- `only_my_college = true` becomes `my_college` for both the filter and the visibility.
- Everyone else gets `all_colleges` for both, and no row is left without a value.
- Nobody starts out visiting: the discovery cluster is empty and the version is 0.
- Profiles that are already active count as activated and seen, so they get no success screen.
- The published view exposes the new columns and the effective cluster.
- The check constraint refuses unknown values.

### Eligibility matrix

- `rules.test.js` covers every combination of my filter × my visibility × their visibility ×
  same or different college.
- `discovery.integration.test.js` runs the same rules on Postgres and Redis. It covers:
  - both sides of the filter and visibility rules
  - the read-time check
  - pending and hidden profiles never appearing as candidates
  - two-way visiting with the label
  - the flag-off kill switch
  - a visitor's own visibility still applying away from home
  - the read check following the current cluster
  - D15 college moves
- The API tests cover:
  - the cluster list with no counts
  - switching, including auto-turning-off "my college" and saying so
  - quiet clusters being refused
  - the daily limit
  - the D14 lock
  - legacy writes
  - a deleted cluster resetting to home
  - `/v1/config`
  - the pending gates
  - one-time activation that does not end onboarding (the summary still emits the one onboarded event)
  - D16

### Stale decks

- A build for an older settings version is refused, and the newer one is written.
- Concurrent switches in any order leave only the latest version.
- A deck written by an older worker without a version reads as version 0.
- The version is read from Postgres by both the viewer and the read check.
- A failed build is counted by reason and rethrown, so the job retries.

### Light load (`load.integration.test.js`, in-process, flags on)

20 students × 15 rounds, against the 800 ms p95 target:

| Route                         | n   | p50    | p95    |
| ----------------------------- | --- | ------ | ------ |
| GET /v1/deck                  | 600 | 162 ms | 233 ms |
| GET /v1/me/discovery-settings | 300 | 38 ms  | 147 ms |
| PUT /v1/me/discovery-settings | 300 | 43 ms  | 139 ms |

No 5xx responses. k6 is not installed in this environment, so this replaces a k6 run.

### Suites

| Suite                                                                  | Result                             |
| ---------------------------------------------------------------------- | ---------------------------------- |
| API (full suite)                                                       | 1371 passed, 13 skipped            |
| Contracts                                                              | 1778 passed                        |
| features-core                                                          | 112 passed                         |
| i18n                                                                   | 28 passed                          |
| Web component                                                          | 42 passed                          |
| Mobile component                                                       | 51 passed                          |
| Admin                                                                  | 13 passed                          |
| Playwright `phase24.spec.js` (flags on): sign-up, hub, who-can-see     | passed                             |
| typecheck, lint, prettier, boundaries, contracts:check, contracts:diff | clean; no breaking contract change |
| Web bundle                                                             | 182.6 KB gzipped (budget 200 KB)   |

## Differences between the docs and the code

- `DESIGN.md` R1 said that any profile edit rebuilds the deck. In fact only edits that affect
  matching rebuild it at once (ADR 0120). The document is corrected.
- `ARCHITECTURE.md` gains section 15G for discovery clusters and the filter split. The module
  READMEs (profiles, discovery, identity) are updated.

## Assumptions (the safer or more private choice)

- `collegeVisibility` is set through `PUT /v1/me/discovery-settings`.
- Setting visibility to "my college" returns a visitor to their home cluster.
- A legacy `onlyMyCollege=true` write clears the discovery cluster.
- With the clusters flag off, the effective cluster is home. The flag is evaluated per viewer.
- Radar and `eligibleAmong` stay on the home cluster.
- A deck with the wrong version is treated as missing, and the cold fallback serves.
- Low-activity clusters are listed but cannot be selected.
- Activation-seen is a PUT, so repeating it is harmless.
- Gossip reactions are gated for pending users along with posting.
- Profiles of users under 18 are never active.
- A first name that breaks the text rules is dropped, and the hub asks for it again.
- D15 runs through the script and a job every 10 minutes.
- Existing active users are backfilled as having seen the activation screen.
- Activation does not complete onboarding (ADR 0118 amendment). The first version did, and the web
  e2e suite showed it skipped the summary's required privacy and "who can find me" choices.
- The sign-up first-name field and the verified-college line appear only when `onboarding.v2` is on,
  so behaviour with the flag off is unchanged.
- Pending users get locked Search and Radar tabs. Gossip and Events stay browsable, and the server
  blocks posting and joining.
- `SIGNUP_DETAILS_REQUIRED` now carries the public college name and short name, and only after a
  correct code.
- The funnel is reported as gauges from the 10-minute job.

## Risks

- **Cluster quality depends on production data.** Every college needs the right cluster and a
  short name, or the "Visiting from" label falls back to the full name.
- **Pending gates are always on.** A user who was active and now fails a newly required field sees
  the hub instead of the deck. D16 keeps their matches and chats.
- **The privacy-notice text is a draft.** It needs a lawyer before `discovery.clusters.v1` is
  turned on.

## Before turning on the flags

Follow the checklist in `docs/runbooks/discovery-clusters.md`:

1. **Colleges and clusters.** Check production colleges and clusters with the SQL in the runbook:
   every college has a cluster, a short name and the right city.
2. **Live flag values.** Confirm the live values in `platform.feature_flags`, the `render.yaml`
   env values, and `DISCOVERY_CLUSTER_MIN_ACTIVE`.
3. **Privacy notice.** Get lawyer sign-off on the privacy-notice draft. Bump the notice version only if
   the lawyer asks.
4. **Grafana.** Run `node infra/grafana/sync.js` to publish the new dashboard and alerts.
5. **Flag order.** Turn the flags on in this order: `discovery.college_filter.v1`, then
   `onboarding.v2`, then `discovery.clusters.v1` (allowlist first).
