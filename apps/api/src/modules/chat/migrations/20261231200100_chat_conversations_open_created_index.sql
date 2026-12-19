-- Up Migration
-- Phase 27, Stage 4 (docs/ops/database.md): the chat-games nudge sweep (every five minutes) reads
-- open conversations oldest first. Without an index it scanned every conversation and looked up
-- each one's last message (667 ms at 20k conversations; it would pass the 5 s statement timeout
-- near 150k). With this index it walks open conversations in order and stops at LIMIT (2.7 ms).
-- Expand-only; see the clubs index migration of the same day for the CONCURRENTLY note.
CREATE INDEX IF NOT EXISTS conversations_open_created ON chat.conversations (created_at)
  WHERE closed_at IS NULL;

-- Down Migration
DROP INDEX IF EXISTS chat.conversations_open_created;
