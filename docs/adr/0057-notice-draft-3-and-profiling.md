# 0057 — Privacy notice 2026-12-draft-3 and profiling

- Status: Accepted (Phase 16, Stage 3). Marked draft: lawyer review required.

## Decision

- **A new notice version**, `2026-12-draft-3`, the server default (`PRIVACY_NOTICE_VERSION`) and
  the version both apps ship. Everyone who agreed to an earlier one is asked again at the next
  sign-in, as for every earlier version (owner decision D10 of Phase 15B). The earlier texts
  stay shipped so the text a student agreed to can be shown again.
- **What it adds.** The new profile fields (what you are looking for, relationship style with
  its visibility choice, interests, prompts, lifestyle, languages, home state, height, course,
  dealbreakers); what is recorded about deck use (cards shown, likes and passes, profile
  opens, three or more photos, a time bucket and never seconds, chat milestones as counts);
  that it is used to understand the deck and, later, to improve it, that **today it does not
  change who is shown**; the retention (60 days for cards shown, 180 for the rest); that it is
  erased with the account and included in Download my data.
- **Profiling honesty.** The notice does not claim personalisation that does not exist yet.
  When Phase 17 turns learning on, the notice gets another version and the consent is asked
  again, with the controls (reset, off) that phase adds.
- **Production stays off.** `recs.tracking` is off in production at launch (owner decision
  D5) until the notice has been reviewed; the notice describes what is recorded when it is on.
- Dealbreakers and the relationship style are described as optional and the style's visibility
  as the student's choice (ADR 0052); the diet dealbreaker's discrimination risk stays recorded
  in ADR 0052, not in user-facing copy.

## Consequences

- One more re-ask of consent. No migration: consent rows already store the notice version.
