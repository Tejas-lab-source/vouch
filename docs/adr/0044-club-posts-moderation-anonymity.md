# 0044 — Club posts: checks, pre-moderation, edits, anonymity and retention

- Status: Accepted (owner, Phase 15B Start Plan and approval of 2026-11-30; D7, D8)
- Phase: 15B, Stage 2

## Context

Students with a club grant (ADR 0043) post events and updates for the club. Posts must be safe
before they reach the feed. Posters must be anonymous to users but known to Vouch. Deleted posts
must be available for legal requests for a while, and then really gone.

## Decision

- **A post** is an `event` (title, start, optional end, venue, city and https registration link)
  or an `update`. It has text of up to 2,000 characters, 0–6 images and an audience (`all` or
  the club's `college`).
- **Who may post:** the holder of an active grant for that club, while the club is visible and
  the `club.feed` flag is on. Any poster of a club may edit or delete the club's posts (they
  are the club's); every version records who made it.
- **Limits:**
  - `CLUB_POSTS_PER_DAY` (5) posts per club per rolling 24 hours, counted under a lock on the
    club row, so concurrent posts cannot pass it (deleted posts count too);
  - 30 writes per person per hour (fail closed).
- **Checks** (the feed profile of ADR 0042) on the text and event fields:
  - broken link rules (not `https://`, a shortener, more than 2 links, or a bad registration
    link) **refuse** the post with `LINK_NOT_ALLOWED`;
  - a review rule (the chat rules and the blocked terms) sends it to review, with the rule ids
    in `review_reasons`.
- **Images** are `post_image` uploads of the poster, checked by media like profile photos and
  never face-indexed. A post waits in `processing` until every image has a result. Media's
  photo events update the post. A per-upload advisory lock taken by both the post transaction
  and the image consumer makes sure neither misses the other. A rejected image rejects the post
  with a reason.
- **Pre-moderation:** a poster's first `CLUB_PREMOD_POSTS` (3) published posts per club, any
  review rule, and any image held for review go to `in_review`; otherwise the post publishes.
- **Staff review** (moderators): approve, hold or reject, with a reason the poster sees (push and
  email, `club.post_moderated.v1`). Moderators can also hide and show posts. Removing a post and
  seeing who wrote it (the history) are **admin only**, and every history view is audited.
- **Edits** (D8): each one is checked again and appended to `post_edits` (append-only; only
  the editor column can be updated, for erasure).
  - A clean edit of a published post stays published, marked edited.
  - An edit that needs review goes to `in_review`, so it is hidden until a moderator approves it.
  - Rejected or deleted posts cannot be edited (`POST_NOT_EDITABLE`).
- **Anonymity:** every user-facing post is built from a club-only view: the club, text,
  links with their domains, approved images and event details. No user id, public id, name or
  photo of a poster appears in any user, poster or moderator response. Co-posters see the
  club's posts, not each other (D7). A test checks the responses for the poster's ids.
- **Reports** (ADR 0041): clubs contributes the `safety.contentEvidence` and
  `safety.contentAction` steps.
  - Evidence: the post or club as it is, with the reported images.
  - Action: disable (at once for NCII and impersonation), restore, or remove (the post is
    deleted; the club is hidden).
  - Clubs declares `dependsOn: safety` so its steps are added after safety defines the
    pipelines; safety still never depends on clubs.
- **Deletion and retention:**
  - A deleted post (by a poster, an admin or a report) is hidden at once and kept for
    `LEGAL_RETENTION_DAYS` (180).
  - The daily `clubs.tick` then erases the post, its versions and its image files, unless its
    author is under a legal hold; then it waits until the hold ends.
- **Account deletion:** the posts stay as the club's posts. The author and editor ids become
  the "erased" id `00000000-0000-0000-0000-000000000000`, so nothing links them to the person.
  Interests are deleted. A deletion under a legal hold (`user.erasure_deferred.v1`) only ends
  club access; nothing is erased until `user.deleted.v1`.
- **Lawful requests:** a new scope `clubs` returns the account's access requests (never the
  coordinator's details), grants, and every post it wrote, with each version.

## Consequences

- Posts never show who wrote them; a legal request or an admin history view is the only way to
  tie a post to a person, and both are logged.
- Erased posts lose their image files on the next tick after the retention period.
- Events that have ended are moved off the feed by the feed query (ADR 0045), not by a job.
