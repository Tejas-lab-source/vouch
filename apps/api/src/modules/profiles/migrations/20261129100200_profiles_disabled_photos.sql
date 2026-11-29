-- Up Migration
-- Phase 15A (ADR 0033, "disable first"): a reported photo can be disabled at once and restored
-- after review. A disabled photo is never on a card.
ALTER TABLE profiles.photos ADD COLUMN disabled_at timestamptz;

-- Down Migration
ALTER TABLE profiles.photos DROP COLUMN disabled_at;
