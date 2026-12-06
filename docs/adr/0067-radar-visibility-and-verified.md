# ADR 0067: Radar visibility settings and what "verified" means (Phase 18)

Status: proposed (Phase 18 Start Plan). Two points need the owner's decision (see "Questions").

## Context

The spec asks for a per-user visibility setting `nobody | matches_only | verified_students`, default `matches_only`, and says "verified must use the existing verification state".

## What the existing verification state is (traced)

- `identity.users.verification_method` is `college_email` (Path 1) or `id_card` (Path 2 and the ID-card fallback). The card badge is derived in `profiles/application/cards.js`: `college` if the method is `college_email`, otherwise `id`.
- A person can appear to others only when `identity.users.status = 'active'` (published view `identity.active_users_v`) and their profile is `active` and not hidden (`profiles.candidates_v`). Path 2 users become active only after the face check and ID review; a Path 1 user whose face check was requested or whose graduation lapsed is hidden by `hidden_reasons`.
- So **every person who can appear anywhere is already verified**, and there is no third "unverified but visible" group.

## Decision

- **Settings** in `radar.settings` (`user_id`, `visibility`, `session_minutes`, `updated_at`):
  - `nobody`: Radar cannot be started (the session endpoint returns `RADAR_HIDDEN`), and the user sees nobody.
  - `matches_only` (**the stored default**): only people you have an active match with can see you, and you can see only them.
  - `verified_students`: any eligible, verified student (by the rule above) can see you, and you can see them.
- **Symmetric, always.** A viewer sees a target only if the target's setting allows the viewer **and** the viewer's own setting allows the target. A person cannot browse Radar while invisible. This removes the "lurker" case.
- **`verified_students` reuses exactly the badge logic**: eligible and `verification_method ∈ {college_email, id_card}` (a check on the same identity view the badge uses, not a new rule). Because every active account satisfies it, it means "any active student". A stricter tier (for example only people who passed a face check) does not exist in the data for Path 1 and is out of scope.
- **`matches_only` needs a published view**, `matching.active_matches_v` (user_low, user_high, not unmatched, not anonymised), additive, readable by `vouch_views`.
- **First use:** the consent screen shows the visibility choice, with `matches_only` selected, and plain words about what each choice means (ADR 0070).

## Questions for the owner

1. **With the default `matches_only`, strangers cannot see each other, so no wave between non-matches can happen until someone picks `verified_students`.** At launch almost nobody has matches yet, so Radar would look empty. Options: (a) keep the safe default and rely on the consent screen to explain the choice (recommended; the person decides knowingly), (b) default to `verified_students` (more useful, less private), (c) no default: the person must choose before Radar starts. I recommend (a) as in your spec, and measuring how many people switch.
2. **Should people you already passed or liked in the deck appear on Radar?** The existing read check excludes anyone you have swiped on. Recommended for v1: keep excluding (no duplicate "waves", no re-showing someone you rejected). The cost: a person you liked earlier who is next to you will not show up.

## Consequences

- Tests: all nine combinations of the two settings; a `nobody` viewer sees nothing; an unmatch removes a `matches_only` pair at once; `verified_students` never includes banned, hidden, blocked or restricted people.
