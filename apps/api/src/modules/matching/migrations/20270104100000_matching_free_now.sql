-- Up Migration
-- Phase 34 (Free now, flag free_now.v1): "I'm free for an hour" and waves. NO location of any
-- kind: no position, place or distance column, here or anywhere. Waves are NOT swipes: they never
-- count as likes, never use the like limit and are kept apart from matching.swipes. Expiry is
-- checked when read (ends_at > now); the nightly matching.retentionTick deletes ended hours and
-- expired waves, so nothing older than about a day is kept.

-- One row per person: their current (or last) hour. Starting a new hour replaces the row.
CREATE TABLE matching.free_sessions (
  user_id uuid PRIMARY KEY,
  session_id uuid NOT NULL UNIQUE,
  campus_id uuid NOT NULL,
  activity text NOT NULL CHECK (activity IN ('chai', 'food', 'walk', 'study')),
  audience text NOT NULL CHECK (audience IN ('everyone', 'women', 'matches')),
  started_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > started_at),
  ended_at timestamptz
);
-- The list: who is free now on a campus (filtered by ends_at and ended_at when read).
CREATE INDEX free_sessions_campus ON matching.free_sessions (campus_id, ends_at)
  WHERE ended_at IS NULL;

-- A wave: one per sender, target and sender's hour. It ends with the sender's hour.
-- dismissed_session_id: the receiver said "Not now" during that hour of theirs (never shown to
-- the sender). match_id: the match a wave back made (for "You both waved" in the chat).
CREATE TABLE matching.free_waves (
  id uuid PRIMARY KEY,
  sender_id uuid NOT NULL,
  target_id uuid NOT NULL CHECK (target_id <> sender_id),
  sender_session_id uuid NOT NULL,
  activity text NOT NULL CHECK (activity IN ('chai', 'food', 'walk', 'study')),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  dismissed_session_id uuid,
  match_id uuid,
  UNIQUE (sender_session_id, target_id)
);
CREATE INDEX free_waves_target ON matching.free_waves (target_id, expires_at);
CREATE INDEX free_waves_sender ON matching.free_waves (sender_id, expires_at);
CREATE INDEX free_waves_match ON matching.free_waves (match_id) WHERE match_id IS NOT NULL;

-- Down Migration
DROP TABLE matching.free_waves;
DROP TABLE matching.free_sessions;
