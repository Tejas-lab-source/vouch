# ADR 0073: Gossip moderation pipeline and the fail-closed rule (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

Gossip must never publish threats, sexual violence, self-harm, hate or harassment, or leak who someone is. Automated checks fail (APIs go down, models miss things). The system has to be safe when a check fails.

## Decision

A post is created `pending`. It becomes `live` **only** when all of these pass, or when a moderator approves it:

1. **Layer 1, identity filter** (synchronous, at submit; ADR 0074). A hit blocks the post and tells the person how to fix it. Fuzzy or ambiguous identity hits HOLD.
2. **Layer 1b, blocklist** (synchronous, at submit). An admin-editable, versioned list of English, Hindi, Hinglish and Devanagari terms, matched on normalised text. A hit BLOCKs (or HOLDs for lower severity).
3. **Layer 2, text moderation** (asynchronous, BullMQ job `gossip.moderate`, with retries). The OpenAI Moderation API (`omni-moderation-latest`) behind a port `TextModerationProvider` with adapters `openai` and `fake`. Only the post text is sent: never an author id, user data or metadata. Per-category thresholds are configuration: a flagged violence/threat, self-harm, sexual (including minors), hate or harassment category BLOCKs; a borderline score HOLDs.
4. **Layer 3, human review.** HOLD posts go to the staff review queue. Only a moderator or admin approves or rejects.

**Fail closed.** If the provider errors, times out, answers 429, returns malformed output, or the daily quota is used up, the post is HELD (after the job's retries). If the blocklist or the names/nickname data cannot be loaded, the post is HELD. The only code path that writes `status = 'live'` is `publish(postId, { by: 'pipeline' | moderatorId })`, which for the pipeline requires a stored all-clear for **every** layer (`layer1_ok`, `layer1b_ok`, `layer2_ok` with the blocklist version it was checked against). A test asserts that no other path writes `live`.

**Production guard.** `env.js` refuses a production configuration with `GOSSIP_ENABLED=true` and `TEXT_MODERATION_PROVIDER=fake` or without `OPENAI_API_KEY`. The module also refuses to publish when its provider is `fake` and `NODE_ENV=production`.

**Privacy of the text.** The post text is sent to OpenAI only for moderation. It is never logged and never put in a Sentry event. The privacy notice draft says so (DRAFT — pending lawyer review).

## Alternatives considered

- Publish first, moderate after: rejected (harm is done in the minutes before a check).
- Synchronous Layer 2 in the request: rejected (external latency in the request path; the job gives retries and backpressure).
- Our own classifier: out of scope for v1.

## Consequences

- A post takes a few seconds to go live ("Checking your post…").
- An outage of the moderation API stops posts going live and fills the review queue. Alert: moderation error rate above 5%. Runbook: `docs/runbooks/gossip.md`.
- The re-scan job (when the blocklist or nicknames change) hides newly violating live posts pending review.
