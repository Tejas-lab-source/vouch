# ADR 0088: Search eligibility reuses the existing safety and discovery rules (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

A person appears in a searcher's results only if every rule passes. No rule is re-implemented:

1. Discoverability allows this searcher (ADR 0087) and the target's "only my college" setting is respected.
2. Discovery's `eligibleAmong(viewer, ids, { seenExempt })` (the Radar rule: active accounts and profiles, the discovery cluster, college rule, blocks in both directions, bans, mutual gender/age preferences, dealbreakers both ways). `seenExempt` is the searcher's own swipes, so people they liked or passed can still appear ("Liked", or a changed mind), because `eligibleAmong` otherwise hides every swiped person.
3. `seenExempt` also skips the "they passed you" rule, so a second check on the published matching views removes anyone who passed the searcher.
4. Safety: neither person has an active `search` feature restriction.
5. The searcher is active, with a complete profile, and not restricted.
6. Results are built by `profiles.getCardsFor(viewer, ids)`, which applies `profileViewFor` (Phase 20): a private profile yields its preview card, an active match the full card, a blocked or hidden profile nothing.

"Cross college" means the college rule of discovery: the discovery cluster still applies, so it is "other colleges in your cluster". That is the safer reading of the owner's "any Vouch college"; widening the cluster is a separate decision.
