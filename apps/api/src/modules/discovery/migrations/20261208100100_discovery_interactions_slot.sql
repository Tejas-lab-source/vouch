-- Up Migration
-- Phase 17, Stage 1 (ADR 0059). How an impression was placed in the deck: 0 ranked, 1 exploration
-- slot. Recorded with the deck build id so exploration can be measured and never learned from
-- as if it were a ranked choice. Nullable and additive: older rows and other kinds stay NULL.
ALTER TABLE discovery.interactions ADD COLUMN slot smallint CHECK (slot IN (0, 1));
ALTER TABLE discovery.interactions_held ADD COLUMN slot smallint CHECK (slot IN (0, 1));

-- Down Migration
ALTER TABLE discovery.interactions_held DROP COLUMN slot;
ALTER TABLE discovery.interactions DROP COLUMN slot;
