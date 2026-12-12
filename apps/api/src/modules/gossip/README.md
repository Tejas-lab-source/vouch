# gossip

Phase 19 (ADRs 0072 to 0078): anonymous campus posts by verified students. **Off by default** (`gossip.v1`, `GOSSIP_ENABLED=false`, and off in `render.yaml`).

- **Purpose:** a "Gossip ☕" tab of short text posts (10 to 500 characters), college-scoped, plus a labelled card in the club feed. Anonymous to students, not to Vouch: `author_id` is stored and returned by no user-facing path.
- **Fail closed:** a post is created `pending` and goes `live` only after the identity filter (Layer 1), the blocklist (Layer 1b) and the text-moderation provider (Layer 2) all pass, or a moderator approves. Any provider error, timeout, 429, quota hit or malformed answer holds the post; so does data that cannot be loaded. The API refuses to start in production with the flag on and the fake provider or no `OPENAI_API_KEY`.
- **Layers:** `domain/normalise.js` (fold, romanise Devanagari, leetspeak, repeats), `domain/identity-filter.js` (names, phones, emails, handles, links, roll numbers, rooms), `domain/blocklist.js` (+ `blocklist-seed.js`, staff-editable and versioned), `domain/model-result.js` and `adapters/moderation/` (OpenAI `omni-moderation-latest`, or the fake adapter in dev, test and CI). Only the post text is sent to the provider.
- **Public API (`api.js`):** `feedItems` (clubs' feed), the admin module calls the staff functions (`decide`, `remove`, `legalHold`, `revealAuthor`, `restrictAuthor`, nickname and blocklist CRUD).
- **Events consumed:** `feature.restricted.v1` and `feature.restriction_lifted.v1` (feature `gossip`), `user.banned.v1`, `user.erasure_deferred.v1`, `user.unbanned.v1`, `user.gossip_consent_withdrawn.v1`, `user.deleted.v1`.
- **Events emitted:** `gossip.post_live.v1`, `gossip.post_held.v1`, `gossip.post_blocked.v1`, `gossip.threat_blocked.v1`, `gossip.post_hidden.v1`. They carry ids and a category only, never the text or the author; no push, export of others or log line carries either.
- **Jobs:** `gossip.moderate` (per post, retried), `gossip.rescan` (blocklist or nickname change), `gossip.tick` (every 10 minutes: expire, hold stale pending, gauges), `gossip.nightly` (03:17 UTC: purge, nickname check).
- **Tables owned:** schema `gossip` (see `migrations/`): posts, reactions, reports, nicknames and college toggles, blocklist versions, settings, moderation log. Published views for cross-module reads: `profiles.gossip_names_v`.
- **Admin panels:** `gossip.urgent`, `gossip.review`, `gossip.reported` (moderators and admins); `gossip.nicknames`, `gossip.blocklist` (admins). Revealing an author is admin only and audited (`platform.pii_access_log` and the audit log).
- **Operations:** `docs/runbooks/gossip.md`. **Legal drafts:** `docs/legal/gossip-legal-drafts.md`.
- **Phase 25 (feed v2, ADR 0122):** `feedItems` also serves the unified feed: one gossip card
  after every `GOSSIP_FEED_RATIO − 1` other cards in For You (never more than two in a row, never
  a page of tea alone), the Gossip tab, "Tea of the day" and "Trending Tea ☕" in the highlights.
  The card shows the nickname only. A double-tap on a card is the ☕ reaction (`coffee`); a
  pending profile cannot react (`409 PROFILE_INCOMPLETE`). The anonymity walker test covers
  `/v1/feed/v2`, `?tab=gossip` and `/v1/feed/highlights`.
