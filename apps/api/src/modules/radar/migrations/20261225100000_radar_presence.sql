-- Up Migration
-- Phase 29 (ADR 0132): Radar ON is a durable choice. `enabled_at` is when the person switched
-- Radar on (NULL = off); Radar switches itself off RADAR_ON_MAX_HOURS later. Expand-only: a
-- nullable column with no default is a metadata change. No position data (ADR 0070).
ALTER TABLE radar.settings ADD COLUMN enabled_at timestamptz;

-- Down Migration
ALTER TABLE radar.settings DROP COLUMN enabled_at;
