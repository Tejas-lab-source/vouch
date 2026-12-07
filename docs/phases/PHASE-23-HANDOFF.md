# Phase 23 (Events) — handoff

Branch `claude/phase-23-events`. Resume with: `continue Phase 23 from PHASE-23-HANDOFF.md`.

## Done (pushed)
- Stage 0: ADRs 0103–0112, ROADMAP/PROGRESS rows, `docs/phases/PHASE-23.md` (commit 9e45417).
- Contracts (commit 1afcae3): `common/events.js`, `http/events.js` (21 user endpoints), `http/events-admin.js` (12 admin endpoints), `events/events.js` (5 domain events), widened enums (`RestrictableFeature`+`events_host`, `ContentTargetType`+`event`, `ReportContext`+`event`, pipelines targetType+`event`), 5 error codes + messages, `EVENTS_*` env, 3 flags in `config-route.js`, render.yaml/.env.example (flags false), fixtures `packages/contracts/test/fixtures/events.js`; `contracts:check`/`diff`, typecheck, lint green.

## Left (checklist)
1. Migrations: `vouch_events` role + grants (platform), `events` schema, safety widening (reports target/context, `feature_restrictions.feature` CHECK incl. `events_host`), published views (`identity.events_users_v`, `safety.face_passed_v`, `safety.reports_actioned_v`); register role in `platform/db.js`, `test/db/helpers.js`, `scripts/backup.js`.
2. Gossip `moderateText` API; events module (domain/application/pg/http/admin panels/api/manifest), admin wiring, clubs feed integration, notification templates/consumers (no address), seeds, metrics, log suppression for `/v1/events*` routes.
3. Backend tests per spec (address privacy, routing matrix, joining, money, ratings, notifications, feed, deletion).
4. Clients: features-core hooks, i18n en+hi, web, mobile, admin panels.
5. Metrics/Grafana + alerts, Playwright e2e (incl. private-venue flow), p95 check, runbook `docs/runbooks/events.md`, legal drafts, module README, design-system.md, ARCHITECTURE.md, completion report, PR "Phase 23: Events (flags off)", CI green.

## Failing tests
None known at last commit.
