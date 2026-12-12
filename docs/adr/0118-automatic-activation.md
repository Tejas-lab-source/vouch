# ADR 0118: Automatic activation and the success screen (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

- Whenever a change leaves `missingRequirements` empty and the profile is not hidden,
  `applyChange` makes it `active` (existing `nextStatus`). On the **first** transition to active
  (`activated_at IS NULL`): set `activated_at` (guarded by the row lock and `activated_at`), so
  the success screen is due once. Activation does **not** complete onboarding and does not emit
  `profile.onboarded.v1` (see the amendment below).
- Before activating, the identity check (`identity.users.status = 'active'`, which excludes
  banned, deleted and pending review) and the age check (18+ from `birth_date`) must pass.
- `completeOnboarding` stays, is idempotent, and is still the only place that sets
  `onboarding_completed_at` and emits `profile.onboarded.v1`.
- One-time success screen: server flag `activation_seen_at`, set by
  `PUT /v1/me/profile/activation-seen`, so it shows once across devices.

## Amendment (Phase 24 CI, 2026-12-12)

The first version also completed onboarding on activation. The web e2e suite showed this skipped
the optional steps and the summary screen, and with them the required "public or private"
(Phase 20) and "who can find me" (Phase 21) choices, even with every Phase 24 flag off. The safer
reading is kept: activation only records `activated_at`; onboarding ends at the summary as
before. The status change already queues the deck build through `profile.updated.v1`.
