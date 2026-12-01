# 0043 — The clubs module, club access requests and grants

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30)
- Phase: 15B, Stage 1

## Context

Verified college clubs post events and updates in a Feed tab. Posting must be limited to people
staff have approved for a club of their own college. Proof and the faculty coordinator's details
are sensitive and must be seen only by staff, for a limited time. Access must end when the person
stops being an eligible student, and the feature must be switchable per environment and per
account without a redeploy (owner decision D1).

## Decision

- **A new `clubs` module** with its own schema and NOLOGIN role (`vouch_clubs`). It depends on
  identity (users, verification facts, graduation, the bot check) and media (uploads, proofs).
  Nothing depends on clubs except admin, so no cycle is possible (safety reaches clubs through
  the pipelines of ADR 0041).
- **Tables:** `clubs` (the official Vouch club is seeded, id `…c1b0`), `access_requests`,
  `grants`, `guideline_acceptances`, plus the post tables of ADR 0044.
- **Requests:**
  - for an existing club of my college (`clubId`) or a proposed new club (name, category,
    about, optional logo); staff see existing names that look alike;
  - server-enforced: same college only, one open request per person, at most
    `CLUB_MAX_POSTERS` (3) active posters per club, the current guidelines version accepted;
  - abuse limits: Turnstile, 20 per IP per hour and `CLUB_REQUESTS_PER_DAY` per person
    (fail closed);
  - the club link must be `https://` and not a shortener (the feed link rule of ADR 0042).
- **Sealed evidence:** the proof (read once from media, never processed or published) and the
  faculty coordinator's name and email are sealed with the PII key (AADs `clubs.proof:{id}` and
  `clubs.coordinator:{id}`). Staff open them on one admin route; every view writes
  `platform.pii_access_log` (purpose `club_review`) and the audit log. Both are deleted
  `CLUB_PROOF_RETENTION_DAYS` (30) after the decision by the daily `clubs.tick`.
- **Decisions** carry a reason shown to the requester; approving a new club creates it. The
  requester alone is told, by push (notifications) and email (identity opens the address for
  that one email; purpose `club_notice`).
- **Grants** last `CLUB_GRANT_MONTHS` (12). A reminder goes out `CLUB_GRANT_REMINDER_DAYS` (30)
  before expiry, once; a renewal is a short request staff decide. A grant ends on:
  - expiry (`clubs.tick`), a lapsed graduation (`user.graduation_changed.v1`), a ban
    (`user.banned.v1`), account deletion or deferred erasure, a staff revoke, or a renewal;
  - each end emits `club.grant_ended.v1` (records only; nobody is notified).
- **Anonymity:** club and request responses describe the club only. Who holds a grant is shown
  only in the admin panels (`adminListClubPosters`, admin role).
- **The feature flag (D1):** the stored flag `club.feed`, or `FEED_ENABLED` when none is stored
  (on in development and staging, off in production). A flag with a `users` rule (public ids)
  turns the feed on for test accounts in production without a redeploy; `GET /v1/config` always
  reports `club.feed`. Flag keys are lowercase, so the plan's `clubFeed` is stored as
  `club.feed`. Runbook: `docs/runbooks/club-feed.md`.

## Consequences

- A user who loses eligibility loses posting at once; past posts stay, attributed to the club.
- Proof images are never served by the CDN; only one admin route returns them, decrypted.
- The flag adds one cached read (30 s) per feed request.
