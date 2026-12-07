# Phase 23 (Events) — handoff

Branch `claude/phase-23-events`. Resume with: `continue Phase 23 from PHASE-23-HANDOFF.md`.

## Done (pushed)

- Stage 0: ADRs 0103–0112, ROADMAP/PROGRESS rows, `docs/phases/PHASE-23.md` (commit 9e45417).
- Contracts (commit 1afcae3): `common/events.js`, `http/events.js` (21 user endpoints), `http/events-admin.js` (12 admin endpoints), `events/events.js` (5 domain events), widened enums (`RestrictableFeature`+`events_host`, `ContentTargetType`+`event`, `ReportContext`+`event`, pipelines targetType+`event`), 5 error codes + messages, `EVENTS_*` env, 3 flags in `config-route.js`, render.yaml/.env.example (flags false), fixtures `packages/contracts/test/fixtures/events.js`; `contracts:check`/`diff`, typecheck, lint green.

- Migrations (pushed): `apps/api/migrations/platform/20261223100000_platform_events_role.sql`, `..._100200_platform_events_grants.sql` (pii_access_log purposes `event_host_review`, `event_address_access`); `safety/migrations/20261223100100_safety_events_targets.sql` (target_type/context 'event', restriction feature `events_host`, views `safety.events_face_passed_v`, `events_upheld_reports_v`, `events_upheld_event_reports_v`); `identity/migrations/20261223100100_identity_events_users_v.sql`; `modules/events/migrations/20261223100300_events_schema.sql` (schema + seeded 14 categories). `events` registered in `platform/db.js` DB_MODULES, `test/db/helpers.js` (MODULE_ROLES, PUBLISHED_VIEWS), `scripts/backup.js` ROLE_MIGRATIONS. Verified they apply (migrations.test.js only fails on its EXPECTED_MIGRATIONS/EXPECTED_TABLES lists, which must be updated once the events module manifest exists so its migration dir is discovered).

## Integration notes for the next session

- Module template: `apps/api/src/modules/search/{manifest.js,ports.js,api.js,adapters/{wiring.js,pg/stores.js,http/routes.js,admin/panels.js}}` and clubs for pipelines. Report integration: events contributes steps `safety.contentEvidence` / `safety.contentAction` via `contribute:` in the manifest (see `clubs/manifest.js`, `clubs/application/posts.js` ~L860); the existing `reportContent` endpoint now accepts targetType `event`. Host/attendee reports use user reports with context `event` (`safety/application/moderation.js` context handling must accept it; `reports_event_recent` index exists).
- Restriction `events_host`: widen `feature` unions in `safety/application/restrictions.js` JSDoc; consume `feature.restricted.v1` to cancel upcoming events + notify attendees.
- Cover images/organiser documents need a media purpose (`event_cover` processed like `club_logo`, `host_document` like `club_proof`) plus an events upload endpoint — NOT yet in contracts (add additively); until built, `coverUploadId`/`documentUploadId` are accepted by contracts but the backend must validate via `media.uploadOf`.
- Gossip `moderateText` API not yet added (use `gossip/application/layer1.js` + fake provider markers).
- Web/mobile `features.js` flag maps (`apps/web/src/app/features.js`, `apps/mobile/src/app/features.js`) need `events.v1`/`events.private_venues`/`events.trips`.

## Done since (commit b119511, pushed)

- Events module backend complete and wired: `apps/api/src/modules/events/{manifest,api,ports}.js`, `adapters/{wiring,pg/stores,http/routes,admin/panels}.js`, `application/{common,events,joins,hosts,ratings,staff,lifecycle}.js`, `domain/rules.js`; registered in `modules/index.js`; admin module wraps the 12 staff endpoints (`admin/application/admin.js`, `admin/adapters/http/routes.js`, manifest dependsOn `events`); request-log suppression for events routes (`platform/radar-privacy.js`); gossip `moderateText`; safety `event` context/target; notification template `events.notice`.
- typecheck, lint, prettier, boundaries, contracts:check, db roles/migrations/boot tests green.
- Integration tests written, NOT yet run/passing: `apps/api/test/modules/events/{helpers,flow.integration.test}.js` (host application, routing, joining, address privacy). The module application layer has never executed: expect bugs; fix them while running these tests (`npx vitest run test/modules/events`).
- Full API suite was started once after wiring (log /tmp/full1.log, may be gone); re-run and compare.

## Left (checklist)

1. Run + fix the events integration tests; add tests: money/notice, moderation fail-closed, ratings + felt-unsafe, auto-pause/restriction cancel, notifications (no address, prefs), feed caps/flags, deletion/erasure, flags-off (high-risk NOT_FOUND), log hygiene, authz/fixtures coverage.
2. Clubs feed integration (`events.feedItems`), seeds (sample localities), web/mobile `features.js` flag maps, grafana/metrics registrations (grafana.test.js lists metric names), nightly consistency grants if any.
3. Clients: features-core hooks, i18n en+hi, web, mobile (+component tests), admin panels in apps/admin.
4. Metrics/Grafana + alerts, Playwright e2e (incl. private-venue flow with flags on), p95 check, runbook `docs/runbooks/events.md`, legal drafts (DRAFT — pending lawyer review), module README, design-system.md, ARCHITECTURE.md, ADRs as built, ROADMAP/PROGRESS ("Report sent"), completion report, PR "Phase 23: Events (flags off)", CI green.

## Failing tests

Unknown until the events integration tests run.
