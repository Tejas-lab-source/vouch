# ADR 0072: Gossip anonymity model (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

Gossip posts are anonymous to other students and **not** anonymous to Vouch. A leak of the author's id would cause real harm (retaliation, bullying). A post nobody can trace would be a place to threaten people. The model has to satisfy both.

## Decision

- `gossip.posts.author_id` is stored. It is selected only by (a) the author's own reads (`GET /v1/me/gossip/posts`), (b) the moderation pipeline inside the module, (c) the admin "reveal author" action, and (d) the lawful-request export. No other query returns it.
- User-facing schemas are `z.strictObject`s without any author field. A post is shown by an opaque post id, a **nickname**, the text, its age and reaction counts. Reactions store the user id, but only counts and the viewer's own reaction are returned.
- Nothing author-identifying is put in events (`gossip.*` events carry post ids and categories only), pushes (none are sent for Gossip in v1), feed items, sockets, logs or Sentry.
- Revealing an author is **admin only**. It writes a `platform.pii_access_log` row (purpose `gossip_reveal`) and an audit entry in the same transaction, and needs a written reason. Moderators see the post and the reason category, never the author, unless an admin escalates.
- The lawful-request flow gets a `gossip` scope: the person's posts (with status), reactions and reports they filed.
- The consent screen text (versioned by `GOSSIP_CONSENT_VERSION`, purpose `gossip`): "Anonymous to students. Not anonymous to Vouch. Threats and illegal content will be acted on and may be shared with authorities." `PRIVACY_NOTICE_VERSION` is not changed.

## Alternatives considered

- Hashing the author id per post: still linkable by staff, no benefit, and harder to delete with the account.
- Truly anonymous (no author id): rejected; we could not act on threats or answer lawful requests.

## Consequences

- A test walks every Gossip and feed response and every Gossip event for author fields (the anonymity invariant).
- No "same author" marker, no per-author ordering signal, and the nickname is chosen per post, so posts cannot be linked by style of nickname alone.
- Account deletion removes the person's posts and reactions (ADR 0076).
