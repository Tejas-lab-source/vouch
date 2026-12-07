# ADR 0076: Gossip retention and legal holds (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

Anonymous posts are personal data of their author (we hold the author id). We should keep as little as possible, but threats and reported content may be needed as evidence.

## Decision

- Posts **expire** 7 days after going live (`GOSSIP_POST_TTL_HOURS`, default 168) and are hidden everywhere from that moment.
- **Normal** expired or deleted posts (never reported, never removed, no hold) are hard-deleted `GOSSIP_PURGE_DAYS` (default 30) after they expire or are deleted, together with their reactions.
- **Blocked threats** (`threat`), **reported** posts and posts **removed by staff** are kept for `LEGAL_RETENTION_DAYS` (the existing setting), and longer while a **legal hold** applies. A threat is put under a hold automatically; an admin can place or release a hold.
- **Blocked posts of other kinds** (identity, hate, harassment, self-harm, sexual violence) keep their text for `GOSSIP_BLOCKED_RETENTION_DAYS` (default 30, for review and appeals) and are then deleted. Self-harm and sexual-violence texts are kept the shortest time permitted by that setting and are visible only to moderators who handle the queue.
- **Account deletion** (`user.deleted.v1`) removes the person's posts and reactions, except posts under a legal hold, which are detached from the deletion only as far as the law requires and are listed in the deletion task for the owner.
- **Ban** or a Gossip restriction hides the person's live posts at once (not deleted); lifting restores them if they have not expired.
- Reactions and reports store the user id so they can be changed or deleted and so reporters can be weighted; they go with the account.
- The `platform.pii_access_log` row of a reveal is kept as the platform keeps such logs.

## Alternatives considered

- Keeping everything for the legal period: more risk, no benefit for normal posts.
- Deleting threats at once: loses evidence.

## Consequences

- Only the Gossip jobs delete (expiry, purge). They skip held rows and are idempotent. **As built:** `gossip.tick` runs every 10 minutes (expires posts past `GOSSIP_POST_TTL_HOURS` and sets their purge date `GOSSIP_PURGE_DAYS` ahead, holds posts stuck in `pending`, publishes the queue gauges); `gossip.nightly` runs at 03:17 UTC (purges what is due, never under a legal hold, and re-checks every nickname against the college's real names). A re-scan of live posts runs as `gossip.rescan` when the blocklist or the nicknames change.
- The privacy notice draft lists these periods (DRAFT — pending lawyer review).
