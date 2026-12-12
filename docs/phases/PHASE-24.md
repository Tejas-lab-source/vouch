# Phase 24 — Discovery clusters, college filter split, profile status, new sign-up and profile completion

Added by the owner on 2026-12-12 and built in one continuous run under that request's approval
(decisions D1–D16 approved). Part A of the roadmap applies otherwise.

## Stages

0. Fix main CI first: Prettier on the generated `axe.json`; the games e2e (a real contrast bug on
   the game card's Report button in one's own bubble, plus retries that reused names).
1. Plan and ADRs 0113–0120; DESIGN.md correction (rebuild triggers).
2. Change B — split `only_my_college` into `college_filter` (viewer) and `college_visibility`
   (owner), backfill, new rule everywhere (ADR 0115).
3. Change A — discovery cluster, settings API, two-way visiting, deck versioning, D15 sync
   (ADRs 0113, 0114).
4. Changes C and D — `profileState`, first name at sign-up, automatic activation, pending access
   gates (ADRs 0116–0119); rebuild triggers (ADR 0120).
5. Clients (web, mobile, admin), i18n en + hi, e2e.
6. Metrics, alerts, runbook, docs, completion report, PR.

## Flags (off by default and in render.yaml)

| Flag                          | Gates                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `discovery.clusters.v1`       | choosing a discovery cluster, visiting                                                          |
| `discovery.college_filter.v1` | the Discover college filter control                                                             |
| `onboarding.v2`               | first name at sign-up UI, pending access, hub, success screen, Discover complete-profile screen |

Ship without a flag: the college data split, backfill and rules; `profileState`; server gates for
pending profiles; rebuild-trigger fix; deck versioning.

## Env

`DISCOVERY_CLUSTER_MIN_ACTIVE` (30), `DISCOVERY_CLUSTER_SWITCH_PER_DAY` (10),
`DISCOVERY_REBUILD_DEBOUNCE_SECONDS` (30).

## Out of scope

Radar and Search cluster changes (D10), scoring or ranking changes, removing `only_my_college`,
bumping `PRIVACY_NOTICE_VERSION`.
