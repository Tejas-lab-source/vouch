# ADR 0085: Recommendation reasons and leakage rules (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

Reasons (Phase 17, ADR 0059) are computed from the candidate's _viewer-visible_ fields. Concretely, the reason builder receives the preview variant when the viewer would see a preview. A hidden interest, language, lifestyle answer, course or intent can therefore never appear in a reason; a test builds a private candidate who shares every field with the viewer and asserts no reason is produced except from visible fields.

Hidden data must not appear in logs, Sentry, metric labels, push payloads, socket events, error messages, link previews or prefetch responses. The access function returns data, never logs it; error messages for denied access are generic `NOT_FOUND`; metrics carry mode counts only; prefetch (deck prefetch) uses `getCardsFor` and so receives previews; there are no OpenGraph pages for profiles.

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.

## As built (Phase 20 completion)

As built, reasons are computed at deck-build time from both people's data and filtered when served: a preview card keeps only `same_college`, `new_here` and `same_campus`.
