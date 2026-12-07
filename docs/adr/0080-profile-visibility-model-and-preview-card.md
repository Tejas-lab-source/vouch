# ADR 0080: Profile visibility model and the preview card (Phase 20)

Status: accepted — pending owner review (written under the Phase 20 single-run approval, 2026-12-07).

## Context

Phase 20 lets a person keep their profile private until a mutual match. The spec is in `docs/phases/PHASE-20.md`.

## Decision

**Modes.** `public` (everyone eligible sees the full profile, as today) and `private` (before a mutual match others see a _preview card_; after it, both see everything). A new user must choose before onboarding can finish (no preselected option, no database default). Existing users are backfilled to `public` with `privacy_chosen_at` empty, which drives a one-time in-app prompt. A profile whose mode is still empty is treated as `private` for enforcement (the safer reading) and is not shown in discovery until the choice is made, because the onboarding requirement is missing.

**Preview card.** Always: first name, age, verified badge, college, one cover photo. Optional, chosen by the owner, hidden by default: bio, relationship intent (`lookingFor`), interests, height, course, home state, languages, drinking, smoking, workout, diet, and the profile prompts. `relationshipStyle` keeps its own rule (shown only when its owner chose `profile` visibility): the stricter rule wins. The card carries `view: "preview"`, `lockedPhotos` (number of approved photos not shown) and `lockedDetails` (true when any answered detail is hidden). Hidden details are never named, only counted generically in the teaser "🔒 N more photos and details unlock when you match".

**Flag semantics.** `profile.privacy.v1` gates _choosing and changing_ privacy (the endpoints, the onboarding step, the Settings screen). It does **not** gate enforcement: once a person is `private`, their hidden data stays hidden even if the flag is later switched off. The flag is off by default and in production.

**Inference limit (known, accepted).** Dealbreaker and preference filters (for example "no smokers") remove people from a viewer's deck on hidden attributes, so a viewer can infer that someone who is shown does not smoke. We accept this for v1: the alternative (ignoring filters on hidden fields) would break matching quality and the filters the user asked for. The privacy notice draft says so.

## Consequences

See `docs/phases/PHASE-20.md` and the completion report for assumptions and residual risks.
