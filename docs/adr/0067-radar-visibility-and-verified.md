# ADR 0067: Radar visibility, matched people and what "verified" means (Phase 18)

Status: accepted (owner, 2026-12-06, "Approved: start Phase 18" with the changes listed under "Owner changes").

## Context

Radar needs a per-user visibility setting. "Verified" must use the existing verification state. The discovery read check excludes everyone the viewer has already swiped on, which would also hide people the viewer has **matched** with.

## What the existing verification state is (traced)

- `identity.users.verification_method` is `college_email` (Path 1) or `id_card`. The card badge (`profiles/application/cards.js`) is `college` or `id`.
- A person can appear to others only when `identity.users.status = 'active'` (view `identity.active_users_v`) and their profile is `active` and not hidden (`profiles.candidates_v`). Path 2 users become active only after the face check and ID review; hidden reasons remove the rest.
- So **every visible person is already verified**: there is no "unverified but visible" group.

## Owner changes (2026-12-06)

1. **Bug to fix first: matched people.** The read check excludes everyone the viewer swiped on, so a matched pair could never see each other and `matches_only` would always be empty. Matched pairs get a **separate eligibility path**.
2. **No default visibility.** The first-use screen requires an explicit choice between `matches_only` and `all_students`.
3. **`verified_students` is renamed `all_students`** everywhere (contracts, database check, UI copy), because every visible user is already verified.
4. **People you passed or liked, who are not matched, stay excluded** in v1.

## Decision

- **Settings** in `radar.settings` (`user_id`, `visibility`, `session_minutes`, `consent_text_version`, `updated_at`). `visibility` is `NULL` until the person chooses, and then one of:
  - `matches_only`: only people you have an active match with can see you, and you can see only them.
  - `all_students`: any eligible student can see you, and you can see them. (Same rule as the badge: eligible and verified by `verification_method`; because every visible account is verified, this means "any active student".)
  - `nobody`: not offered on the consent screen; available later in Settings. Radar cannot be started (`RADAR_HIDDEN`) and the person sees nobody.
- **Starting a session needs a chosen visibility other than `nobody`**, the Radar consent, a valid session and no restriction.
- **Symmetric, always.** A viewer sees a target only if the target's setting allows the viewer **and** the viewer's own setting allows the target. A person cannot browse Radar while invisible.
- **Two eligibility paths, one function.** The new discovery method `eligibleAmong(viewerId, ids, { matched })` serves both:
  - **Strangers** (not matched): `readCheck` (active, college rule, blocks both ways, bans, **not already swiped**) plus the same candidate filters as the deck (mutual gender and age preferences, dealbreakers).
  - **Matched people** (active match, from the new published view `matching.active_matches_v`): the **same `readCheck` with its "already swiped" rule switched off** (an additive option, `skipSeen`), so still: active and not hidden, not deleted, college rule, blocks both ways, bans. The mutual preference and dealbreaker filters are skipped because the two already chose each other and are in a conversation; the person's "only my college" choice is a privacy rule and still applies.
  - For everyone, radar additionally enforces: the Redis block set (instant), the feature restriction (ADR 0069, through the view), both visibility settings, both active sessions and the private-zone rule.
- **The card for a matched person** shows "Matched · Open chat" (opening the existing conversation) and **no Wave** and no Report change. The response carries `relation: "matched"` and the match id; a stranger card carries `relation: "none"` and Wave. A wave to a matched person is refused (ADR 0066). An unmatch removes the person from the matched path at once (and, now being swiped on, from the stranger path), so they disappear from Radar.
- **`matches_only` needs a published view**, `matching.active_matches_v` (`user_low`, `user_high`; not unmatched, not anonymised), additive, readable by `vouch_views`.

## Consequences

- **Radar is empty for new users who choose `matches_only`** (they have no matches yet). The consent screen explains this in plain words so the choice is a knowing one.
- Invariants (Stage 6): a matched pair sees each other under `matches_only` and `all_students`; the matched path still excludes a block (both directions), a ban, a hidden profile, a deleted user, a restricted user, someone with Radar off, someone in a private zone and an unmatched pair; a non-matched person who was swiped on never appears; the card shows "Matched" and never offers Wave to a matched person.
- All nine combinations of the two settings plus `nobody` are tested.

## As built (Stage 6)

Status: accepted; where the built code differs from the text above.

- **Matched pairs keep the preference filters.** The text above says the matched path skips the mutual gender/age and dealbreaker filters. As built, a match is exempt **only** from the "already swiped" rule (`seenExempt`); the same preference and dealbreaker checks as for strangers still apply, because the match had to pass them to exist and a later change of preference should be respected. Everything else in the matched path is as written (active, college rule, blocks both ways, bans, restriction, both sessions, both visibility settings, private zone).
- **`matches_only` and `all_students`** are both honoured for matched pairs; a match does not override someone who chose `nobody`.
- **Swipe rule (Stage 3b):** a person is excluded if the viewer swiped on them in either direction, or if they passed the viewer. A person who only liked or waved at the viewer stays visible, so waving back matches at once.
- **Pass lag:** a pass is buffered for about 5 seconds before it is written, so a person the viewer just passed can stay on their Radar for a few seconds.
- **Settings table:** `radar.settings` has `user_id`, `visibility` (null until chosen), `created_at` and `updated_at`. The session length is not a server setting: the default session length is a client preference (60 minutes, up to the 120-minute server maximum).
