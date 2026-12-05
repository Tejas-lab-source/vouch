-- Up Migration
-- Phase 16 (ADR 0054): counts only, never words. Each side's number of messages and the
-- milestones reached (bit 1 both people have replied, bit 2 ten messages), so the
-- `conversation.milestone.v1` event is sent once per milestone.
ALTER TABLE chat.conversations
  ADD COLUMN low_sent integer NOT NULL DEFAULT 0 CHECK (low_sent >= 0),
  ADD COLUMN high_sent integer NOT NULL DEFAULT 0 CHECK (high_sent >= 0),
  ADD COLUMN milestones smallint NOT NULL DEFAULT 0 CHECK (milestones BETWEEN 0 AND 3);

-- Down Migration
ALTER TABLE chat.conversations DROP COLUMN milestones, DROP COLUMN high_sent, DROP COLUMN low_sent;
