-- Up Migration
-- Phase 23 (ADRs 0103 to 0112): the events module's own data. A private venue's exact address is
-- stored only sealed (`address_sealed`, platform/pii-crypto) and is deleted EVENTS_ADDRESS_PURGE_HOURS
-- after the event; `public_address` exists only for public venues. Attendee lists, ratings and
-- reports are kept per safety and legal retention (ADR 0112).
CREATE SCHEMA events;
GRANT USAGE ON SCHEMA events TO vouch_events;
ALTER DEFAULT PRIVILEGES IN SCHEMA events
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_events;

CREATE TABLE events.categories (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{2,39}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  label_hi text CHECK (label_hi IS NULL OR char_length(label_hi) BETWEEN 1 AND 60),
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 8),
  tier text NOT NULL CHECK (tier IN ('low', 'private_venue', 'trip')),
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100 CHECK (sort_order BETWEEN 0 AND 1000)
);

CREATE TABLE events.localities (
  id uuid PRIMARY KEY,
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 80),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  enabled boolean NOT NULL DEFAULT true,
  UNIQUE (city, name)
);

CREATE TABLE events.hosts (
  user_id uuid PRIMARY KEY,
  host_type text NOT NULL CHECK (host_type IN ('student_host', 'verified_organiser')),
  bio text NOT NULL CHECK (char_length(bio) <= 500),
  categories text[] NOT NULL DEFAULT '{}',
  agreement_version text NOT NULL,
  org_name text,
  approved_at timestamptz NOT NULL DEFAULT now(),
  paused_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events.host_applications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  host_type text NOT NULL CHECK (host_type IN ('student_host', 'verified_organiser')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined', 'needs_info')),
  bio text NOT NULL CHECK (char_length(bio) <= 500),
  categories text[] NOT NULL DEFAULT '{}',
  agreement_version text NOT NULL,
  agreement_accepted_at timestamptz NOT NULL,
  org_name text,
  org_contact_sealed bytea,
  org_registration_sealed bytea,
  document_key text CHECK (document_key IS NULL OR document_key LIKE 'verification/%'),
  decision_reason text CHECK (char_length(decision_reason) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX host_applications_queue ON events.host_applications (status, created_at);
CREATE INDEX host_applications_user ON events.host_applications (user_id, created_at);
CREATE UNIQUE INDEX host_applications_one_open ON events.host_applications (user_id)
  WHERE status IN ('pending', 'needs_info');

CREATE TABLE events.events (
  id uuid PRIMARY KEY,
  host_id uuid NOT NULL,
  college_id uuid NOT NULL,
  category text NOT NULL REFERENCES events.categories (key),
  tier text NOT NULL CHECK (tier IN ('low', 'private_venue', 'trip')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description text NOT NULL CHECK (char_length(description) <= 1500),
  rules text NOT NULL CHECK (char_length(rules) <= 600),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  venue_type text NOT NULL CHECK (venue_type IN ('public', 'private')),
  locality_id uuid NOT NULL REFERENCES events.localities (id),
  area text NOT NULL,
  city text NOT NULL,
  public_address text CHECK (char_length(public_address) <= 300),
  address_sealed bytea,
  capacity integer NOT NULL CHECK (capacity BETWEEN 2 AND 500),
  cost_kind text NOT NULL CHECK (cost_kind IN ('free', 'at_venue', 'upfront')),
  cost_amount integer CHECK (cost_amount BETWEEN 1 AND 100000),
  alcohol boolean NOT NULL DEFAULT false,
  min_age smallint CHECK (min_age BETWEEN 18 AND 30),
  women_only boolean NOT NULL DEFAULT false,
  audience text NOT NULL CHECK (audience IN ('my_college', 'all')),
  auto_approve boolean NOT NULL DEFAULT false,
  cover_upload_id uuid,
  cover_key400 text,
  cover_key1080 text,
  status text NOT NULL CHECK (status IN ('pending_moderation', 'pending_approval',
    'changes_requested', 'live', 'rejected', 'cancelled', 'ended', 'disabled', 'archived')),
  review_note text CHECK (char_length(review_note) <= 500),
  approved_by text CHECK (approved_by IN ('auto', 'admin')),
  cancelled_reason text CHECK (cancelled_reason IN ('host', 'restricted', 'account_deleted', 'admin')),
  disabled_at timestamptz,
  reminded_at timestamptz,
  rating_prompted_at timestamptz,
  address_noticed_at timestamptz,
  address_purged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- The address shape (ADR 0107): public venues keep a public address, private venues only a
  -- sealed one (until it is purged).
  CONSTRAINT events_address_shape CHECK (
    (venue_type = 'public' AND address_sealed IS NULL AND public_address IS NOT NULL)
    OR (venue_type = 'private' AND public_address IS NULL)
  ),
  CONSTRAINT events_cost_shape CHECK ((cost_kind = 'free') = (cost_amount IS NULL)),
  CONSTRAINT events_alcohol_age CHECK (NOT alcohol OR min_age IS NOT NULL)
);
CREATE INDEX events_listing ON events.events (status, starts_at) WHERE status = 'live';
CREATE INDEX events_host ON events.events (host_id, starts_at);
CREATE INDEX events_queue ON events.events (status, created_at)
  WHERE status IN ('pending_approval', 'pending_moderation');
CREATE INDEX events_city ON events.events (city, starts_at) WHERE status = 'live';

CREATE TABLE events.joins (
  event_id uuid NOT NULL REFERENCES events.events (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('requested', 'approved', 'declined', 'waitlisted',
    'cancelled', 'removed')),
  hide_me boolean NOT NULL DEFAULT false,
  attended boolean,
  safety_tips_at timestamptz,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX joins_user ON events.joins (user_id, status);
CREATE INDEX joins_event_status ON events.joins (event_id, status, requested_at);

-- Who opened a private address, and when (ADR 0107). Never the address.
CREATE TABLE events.address_access_log (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('host', 'attendee')),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX address_access_event ON events.address_access_log (event_id, at);

CREATE TABLE events.ratings (
  event_id uuid NOT NULL REFERENCES events.events (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  host_id uuid NOT NULL,
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  tags text[] NOT NULL DEFAULT '{}',
  note text CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX ratings_host ON events.ratings (host_id, created_at);

CREATE TABLE events.rating_flags (
  id uuid PRIMARY KEY,
  event_id uuid,
  host_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('felt_unsafe', 'low_rating', 'upheld_reports')),
  stars smallint CHECK (stars BETWEEN 1 AND 5),
  note text CHECK (char_length(note) <= 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution_note text CHECK (char_length(resolution_note) <= 500),
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rating_flags_queue ON events.rating_flags (status, created_at);

CREATE TABLE events.settings (
  user_id uuid PRIMARY KEY,
  hide_from_feed boolean NOT NULL DEFAULT false,
  trusted_contact_sealed bytea,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed catalog (ADR 0104). Tiers are data, so the owner can change them in the admin panel.
INSERT INTO events.categories (key, label, emoji, tier, sort_order) VALUES
  ('chai_meetup', 'Chai meetup', '☕', 'low', 10),
  ('coffee_meetup', 'Coffee meetup', '☕', 'low', 11),
  ('badminton', 'Badminton', '🏸', 'low', 20),
  ('cricket', 'Cricket', '🏏', 'low', 21),
  ('gym_buddies', 'Gym buddies', '💪', 'low', 22),
  ('movie_night', 'Movie night', '🎬', 'low', 30),
  ('game_night', 'Game night', '🎲', 'low', 31),
  ('study_group', 'Study group', '📚', 'low', 40),
  ('hackathon_team', 'Hackathon team-up', '💻', 'low', 41),
  ('club_night', 'Club night (licensed venue)', '🎶', 'low', 50),
  ('house_party', 'House party', '🏠', 'private_venue', 60),
  ('farmhouse_party', 'Farmhouse party', '🌳', 'private_venue', 61),
  ('day_trip', 'Day trip', '🚌', 'trip', 70),
  ('weekend_trip', 'Weekend trip', '🏕️', 'trip', 71);

-- Down Migration
DROP SCHEMA events CASCADE;
