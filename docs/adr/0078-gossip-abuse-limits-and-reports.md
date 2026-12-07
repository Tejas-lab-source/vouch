# ADR 0078: Gossip abuse limits and reports (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

Anonymity removes the social cost of abuse, so the limits have to do the work.

## Decision

**Who can post** (every value is a `GOSSIP_*` setting): a verified, active account at least `GOSSIP_MIN_ACCOUNT_AGE_DAYS` (7) old; no active Gossip restriction and no ban; the Gossip consent for the current text version; at most `GOSSIP_POSTS_PER_DAY` (3) posts a day and `GOSSIP_COOLDOWN_MINUTES` (10) between posts; text only, `GOSSIP_MIN_CHARS` (10) to `GOSSIP_MAX_CHARS` (500) characters, no images, links or attachments; **no editing** (delete and repost; every new version is re-checked). Reading and reacting need a signed-in verified account.

**Limits** use `platform/rate-limit.js` (counted before the work is done) and respect `platform/pressure.js`: under pressure Gossip reads shed before core routes, and the precheck endpoint sheds first.

**Reactions.** 😂 🔥 😮 ☕ 👀; one per person per post (changeable, removable); counts shown; reactors anonymous. No comments in v1.

**Reports.** `POST /v1/gossip/posts/{id}/report` (a separate route: `POST /v1/reports` names a person, and a Gossip report must never name the author). Each report is weighted by the reporter's standing (`safety.reporter_standing`, through a new additive safety API method `reporterWeights`). When the weighted score reaches `GOSSIP_REPORTS_HIDE_WEIGHT` (default 3) the post is hidden at once and waits for review. A hidden post is restored only by a moderator. Reports from the same person count once. Brigading cannot hide a post by volume alone without weight.

**Repeat offenders.** See ADR 0075.

**Restrictions.** The Phase 18 mechanism with `feature = 'gossip'`; the admin panel gets a feature filter. A restricted or banned person's live posts are hidden.

## Alternatives considered

- Comments in v1: a large moderation surface; deferred.
- Anonymous reports with no weights: easy to brigade.

## Consequences

- The numbers are settings, so the owner can tighten them in beta without a deploy of code.
- Report reasons are a short fixed list (no free text stored from the reporter in v1).
