-- Up Migration
-- Phase 15A (ADR 0033, "disable first"): a reported message can be disabled at once and
-- restored after review. Disabled messages are not served (history, sync, export).
ALTER TABLE chat.messages ADD COLUMN disabled_at timestamptz;

-- Down Migration
ALTER TABLE chat.messages DROP COLUMN disabled_at;
