# 0050 — Prompts section and profile text rules

- Status: Accepted (Phase 16, Stage 1)

## Decision

- **Prompts are the first real section type** on the Phase 6 sections extension point
  (`profiles.profile_sections`, type `prompts`, schema version 1): 1–3 answers, each a catalog
  prompt id (1–30, each at most once) and an answer of 10–200 characters. The answer is the
  user's text; the prompt wording is i18n. Cards carry prompts through `profiles.cardFields`.
- **Text rules** (bio and prompt answers), in `@vouch/domain/text-safety`:
  - A link or a phone number is **refused** with `PROFILE_TEXT_REJECTED` and nothing is saved.
    This keeps contact details out of profiles, where they bypass chat safety.
  - A hit on a scan rule (for example a money request) **saves the text and opens a safety
    review** (`profile.text_flagged.v1` → a system report with `via='profile_scan'`). It never
    blocks the person silently and never auto-hides.
- Bio is 30–500 characters (null clears it), counted after trimming.

## Consequences

- The bio rule applies on every edit path (profile PATCH, onboarding, prompts PUT).
- Reviewers see flagged profile text in the existing safety queue.
