# 0046 — Club posting guidelines and privacy notice `2026-12-draft-2`

- Status: Accepted (owner, Phase 15B approval of 2026-11-30; D10). Both texts are drafts for
  legal review.
- Phase: 15B, Stage 5

## Context

Club posters must agree to rules before they can post, and those rules can change. The club
feed processes new personal data (club access requests, sealed proof and coordinator details,
posts and their authorship, Interested and hidden clubs), so the privacy notice needs a new
version. There are no production users yet; beta accounts agreed to `2026-12-draft`.

## Decision

- **Guidelines:** versioned in `@vouch/i18n/club-guidelines`, like the privacy notice: old
  versions stay so the text someone accepted can always be shown again.
  - The server names the current one (`CLUB_GUIDELINES_VERSION`, `2026-12-draft`).
  - A request must accept exactly that version (`CONFLICT` otherwise), and the acceptance is
    stored per person and version (`clubs.guideline_acceptances`).
  - The text is public on the web (`/club-guidelines`) and in the app.
- **Notice `2026-12-draft-2`** is the default (`PRIVACY_NOTICE_VERSION`, render.yaml,
  `.env.example`). It adds to `2026-12-draft`:
  - what club access and the feed collect;
  - a "The club feed" section: posts show the club; staff can see who wrote a post and every
    such view is recorded; only counts of Interested are shown;
  - the retention of deleted posts and what happens to authorship on account deletion.
- **Asked again at the next sign-in (D10):**
  - `GET /v1/me/consents/notice` returns `{ current, accepted, needed }`;
  - `POST /v1/me/consents/notice` records the current version with the same purposes as before
    (the old record stays as proof);
  - web and mobile show the new notice once, after sign-in, with "I agree"; closing it asks
    again next time;
  - new sign-ups agree to `2026-12-draft-2` directly.

## Consequences

- Changing either text is a new version and a config change; the clients must ship it first
  (`SHIPPED_PRIVACY_NOTICES`, `CLUB_GUIDELINES`).
- The lawyer reviews both before launch (the report's checklist).
