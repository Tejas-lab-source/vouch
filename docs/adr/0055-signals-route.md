# 0055 — The signals route

- Status: Accepted (Phase 16, Stage 3)

## Context

Two things the server cannot see are worth recording: that someone opened a full profile
(and for roughly how long) and that they looked at three or more photos. Only the app knows.
The route that carries them must not become a way to write arbitrary rows about arbitrary
people.

## Decision

- `POST /v1/discovery/signals`: up to 20 signals `{ targetId, kind, dwell? }`, kind
  `profile_open` or `photos_viewed_3plus`, dwell a bucket 1 to 3 (under 2 s, 2 to 10 s, over
  10 s). The client sends a batch every 5 seconds and when the app goes to the background; a
  failed send is dropped, never retried or stored on the device. Strict schema: raw seconds,
  text and unknown fields are `VALIDATION_FAILED`.
- **Only served cards count.** Each target is checked with `wasServed` (the viewer's Redis
  served set, 24 hours). Anything else (not served, yourself, an unknown person) is dropped
  and counted in `vouch_signals_dropped_total{reason}`, never stored, and does not change the
  answer's shape.
- **Once a day per card and kind** (`SET NX` for 24 hours), so a repeat is `duplicate`. The
  accepted batch is one `discovery.signals.v1` event written in a single outbox insert, so a
  crash never leaves half a batch; the consumer writes the rows.
- **Rate limit, failing closed.** `SIGNALS_PER_MINUTE` batches per person (default 60);
  over it is `RATE_LIMITED`, and when the limiter itself is down the request is refused
  (`TEMPORARILY_UNAVAILABLE`): a missing signal costs nothing, an unlimited route would.
  `SIGNALS_BATCH_MAX` is also enforced in code, below the contract's 20.
- **Idempotency.** The standard header is required and replays the stored answer.
- **Response.** The route answers `200 { accepted }`, not `204`. The prompt listed 204; a
  count lets the client and the tests see drops without logs, and costs nothing. Recorded as
  a deliberate difference from the Start Plan (decision D6).
- **Flag.** With `recs.tracking` off the answer is `{ accepted: 0 }` and nothing is written;
  the clients also stop (they read the flag; a missing flag counts as off, so nothing is sent
  before the config has loaded).
- Impressions, likes and passes are server-side and are not accepted here.

## Consequences

- A hostile client can at most report cards it was shown, once a day each, 20 at a time.
- The client buffer is shared by web and mobile (`@vouch/features-core`, `useCardSignals`);
  only the "photo scrolled into view" detection differs.
