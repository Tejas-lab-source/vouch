-- Up Migration
-- Phase 34 (Meet here, flag meet_here.v1). Expand-only; chat's own tables. NO location of any
-- person anywhere: places are busy, public spots set by staff per campus (name, note, exact spot,
-- icon, and a pin in percent of the campus map image, never coordinates). A plan is part of the
-- chat (a `meet` message plus this row), so the report flow and chat retention cover it.

-- Places, per campus (campus ids belong to identity; no cross-schema key, like every module).
CREATE TABLE chat.meet_places (
  id uuid PRIMARY KEY,
  campus_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 120),
  spot text NOT NULL DEFAULT '' CHECK (char_length(spot) <= 120),
  icon text NOT NULL DEFAULT 'pin'
    CHECK (icon IN ('cafe', 'food', 'library', 'gate', 'garden', 'sports', 'building', 'pin')),
  pin_x numeric(5, 2) NOT NULL CHECK (pin_x BETWEEN 0 AND 100),
  pin_y numeric(5, 2) NOT NULL CHECK (pin_y BETWEEN 0 AND 100),
  position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 999),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX meet_places_campus ON chat.meet_places (campus_id, position, name);

-- Plans: at most one open (asked or accepted) per conversation. A plan closes on cancel, on a
-- "not today", on "other place" (replaced), when the chat closes, or 2 hours after meet_at
-- (checked when read; nothing sweeps it).
CREATE TABLE chat.meet_plans (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat.conversations (id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES chat.meet_places (id),
  asked_by uuid NOT NULL,
  asked_to uuid NOT NULL CHECK (asked_to <> asked_by),
  meet_at timestamptz NOT NULL,
  state text NOT NULL
    CHECK (state IN ('asked', 'accepted', 'declined', 'cancelled', 'replaced', 'closed')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX meet_plans_one_open ON chat.meet_plans (conversation_id)
  WHERE state IN ('asked', 'accepted');
CREATE INDEX meet_plans_conversation ON chat.meet_plans (conversation_id, created_at DESC);

-- Each person's own status for an accepted plan ("not left yet" is the absence of a row).
-- Deleted by the nightly chat.retentionTick once the plan is over, so kept no longer than a day.
CREATE TABLE chat.meet_statuses (
  plan_id uuid NOT NULL REFERENCES chat.meet_plans (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('on_the_way', 'here')),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (plan_id, user_id)
);

-- Down Migration
DROP TABLE chat.meet_statuses;
DROP TABLE chat.meet_plans;
DROP TABLE chat.meet_places;
