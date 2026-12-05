# 0051 — Active-profile requirements and the upgrade migration

- Status: Accepted (Phase 16, Stage 1)

## Decision

An **active** profile now needs: name, gender, interestedIn, 2 approved photos, `lookingFor`,
a bio of 30+ characters, 3+ interests and 1+ prompt answer. The server checks all of it; the
database `profiles_active_complete` CHECK enforces everything that lives on the profile row
(prompts live in another table, so that one is checked by the use case).

**This is the one non-additive migration of the phase** (allowed by the owner). Vouch has no
production users, so it applies to everyone, in a safe order, and every step can run again:

1. allow the new hidden reason `profile_upgrade`;
2. move active profiles that lack the new requirements to `pending`, with the
   `profile_upgrade` marker, and clear their onboarding completion;
3. only then tighten the CHECK, so no stored row can violate it.

`profile_upgrade` is a **marker**, not a hidden state: the profile is `pending`, not
`hidden`, and it clears itself when the profile becomes active. The "Complete your profile"
screen is not keyed on the marker (it can be lost when a profile is hidden and unhidden). It
is keyed on the legacy `missing` list being empty while `missingRequirements` is not.

`missing` keeps its old meaning for old clients; `missingRequirements` carries the full list.

## Consequences

- Down migration restores the old CHECK and removes the marker; rows are not reactivated.
- Seed data fills every new field, so decks, e2e and load tests keep working.
