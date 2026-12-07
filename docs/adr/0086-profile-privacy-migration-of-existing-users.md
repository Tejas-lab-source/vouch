# ADR 0086: Migration of existing users and rollout (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

Expand-only migrations add `visibility_mode` (nullable, no default), `privacy_chosen_at`, `visible_fields text[]`, `cover_photo_id`, and per-photo `location`, `face_match`, `face_checked_at`. The backfill sets every existing profile to `public` (no behaviour change) and leaves `privacy_chosen_at` null: the app shows a one-time prompt (web and mobile) to choose; choosing sets the timestamp, "Maybe later" snoozes for 7 days. Photos keep `location = 'public'`.

The feature ships with `profile.privacy.v1` off in `render.yaml` and production. With the flag off nobody can become private, so behaviour is unchanged. Before it is turned on the owner must verify the CDN rule, the R2 credentials for presigning and purging, and the lawyer review of the notice draft (see the runbook and the completion report).

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.

## As built (Phase 20 completion)

Existing users were backfilled to `public` by the migration (`privacy_chosen_at` stays NULL), so `promptDue` is true for them while the flag is on and the prompt is not snoozed (7 days). Seeded and dev users are public.
