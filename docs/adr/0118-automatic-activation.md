# ADR 0118: Automatic activation and the success screen (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

- Whenever a change leaves `missingRequirements` empty and the profile is not hidden,
  `applyChange` makes it `active` (existing `nextStatus`). On the **first** transition to active
  (`activated_at IS NULL`): set `activated_at`, set `onboarding_completed_at` if null, and emit
  `profile.onboarded.v1` exactly once (guarded by the row lock and `activated_at`).
- Before activating, the identity check (`identity.users.status = 'active'`, which excludes
  banned, deleted and pending review) and the age check (18+ from `birth_date`) must pass.
- `completeOnboarding` stays, is idempotent and reuses the same path.
- One-time success screen: server flag `activation_seen_at`, set by
  `POST /v1/me/profile/activation-seen`, so it shows once across devices.
