# 0054 — The interaction log

- Status: Accepted (Phase 16, Stage 3)

## Context

Phase 17 will learn from what students do with cards. Phase 16 only records it: nothing
changes who is shown to whom. The log must be small, easy to delete from, safe to switch off
and impossible to use for anything but this.

## Decision

- **One narrow table**, `discovery.interactions` (discovery's first schema, role
  `vouch_discovery`): `user_id`, `target_id`, `kind` (smallint), `dwell` (bucket 1 to 3),
  `position`, `deck_build_id`, `created_at`. About 90 bytes a row. There is no column that
  could hold text, a location, an exact time or a device id. Kinds: impression, profile_open,
  photos_viewed_3plus, like, pass, match, unmatch, block, both_replied, ten_messages. **A
  report has no kind**: a report removes someone, it is never a taste signal (a test).
- **Every row comes from an event**, written by a discovery consumer in the same transaction
  as its inbox row, so each event is applied once: `deck.served.v1` (now with the build id and
  each card's position), `swipe.recorded.v1` (new, from matching: a like in the like
  transaction, a pass in the batch that stores it), `discovery.signals.v1` (new, the client
  signals), `match.created.v1`, `match.unmatched.v1` (only when a person unmatched),
  `user.blocked.v1`, `conversation.milestone.v1` (new, from chat). Likes and passes stay in
  matching too; the log is a copy for learning, not the source of truth.
- **Chat counts, never words.** `chat.conversations` gets `low_sent`, `high_sent` and
  `milestones`, updated in the statement that takes the next sequence number, on the row the
  send already holds locked. The two milestones (both people replied; ten messages) each emit
  one event, once.
- **Monthly range partitions** by `created_at`. Retention is dropping a partition, not a
  bulk delete. Partitions are made and dropped only by two `SECURITY DEFINER` functions
  (`ensure_partitions`, `drop_partition`) the module role may execute; the role has no right to
  create or drop tables. `drop_partition` accepts only names of this table's monthly
  partitions and never drops a month that ended less than 30 days ago, whatever it is asked.
- **Retention (owner decision D1).** Impressions 60 days, everything else 180. The daily
  `discovery.interactionsMaintenance` job: makes the next months, copies the rows of people
  under a **legal hold** (read from the published view `identity.held_users_v`) into
  `interactions_held`, drops months older than 180 days, deletes older impressions in batches
  of 5,000 per partition (never a held person's), and deletes held copies once the hold has
  ended and the rows are past retention. Copy and drop are one transaction. Rows are stamped
  with the event's time, but never older than 25 days at write time, so the write always has a
  partition (last month's always exists) even after a long outage.
- **Kill switch (owner decision D5).** `recs.tracking`, read with `isEnabledOr(…,
RECS_TRACKING_ENABLED)`: true in code and staging, **off in production at launch**. Off, the
  consumers still take the events (so nothing piles up) but write nothing, and the signals
  route accepts nothing. The flag is in `GET /v1/config`, so the apps stop sending.
- **Outbox volume.** About 4.6 times more events. The high-volume consumer's inbox rows (the
  module's whole inbox, `discovery`) are deleted after 7 days instead of 30 (owner decision
  D1); outbox rows already went at 7. Stage 4 measures the real row size and daily growth and
  corrects the storage table in `docs/data-model.md`.
- **Metrics:** `vouch_interactions_written_total{kind}`, `vouch_signals_dropped_total{reason}`,
  `vouch_interactions_lag_seconds`, `vouch_interactions_partition_bytes{partition}` and
  `…_rows`, on the dashboard "Recommendations — ingestion".

## Consequences

- Erasing a person is two deletes (both columns have an index); the consistency job also
  checks that a deleted account leaves no row.
- A write needs a partition: the migration creates last month to two months ahead and the job
  keeps two ahead; a month of job downtime is covered, and a missed job shows up as the
  partition gauges stopping.
- The deck itself is not changed: D4 (no rebuild for the new fields) and "no ranking in this
  phase" hold.
