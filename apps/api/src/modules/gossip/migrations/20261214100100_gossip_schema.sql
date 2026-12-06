-- Up Migration
-- Phase 19 (ADRs 0072 to 0078): Gossip, anonymous campus posts. `author_id` is stored (staff and
-- lawful requests need it) and is selected only by the author's own reads, the moderation
-- pipeline, the audited admin reveal and the lawful export (ADR 0072). Every post starts
-- `pending`; the DB itself refuses `live` unless every check passed or a moderator approved it
-- (fail closed, ADR 0073).
CREATE SCHEMA gossip;
GRANT USAGE ON SCHEMA gossip TO vouch_gossip;
ALTER DEFAULT PRIVILEGES IN SCHEMA gossip
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_gossip;

CREATE TABLE gossip.posts (
  id uuid PRIMARY KEY,
  college_id uuid NOT NULL,
  author_id uuid NOT NULL,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 1 AND 40),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'live', 'held', 'blocked', 'removed', 'deleted', 'expired')),
  -- Why it is not published (the poster sees only the screen for the category, ADR 0075).
  category text CHECK (category IN (
    'threat', 'sexual_violence', 'self_harm', 'hate', 'harassment', 'sexual', 'drugs',
    'accusation', 'misinformation', 'identity', 'held', 'reported', 'rescan', 'removed')),
  -- Which identity rule fired (name, phone, email, handle, link, roll, room), never the word.
  detail text CHECK (char_length(detail) <= 40),
  urgent boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  hidden_reason text CHECK (hidden_reason IN ('reports', 'restriction', 'rescan', 'staff')),
  layer1_ok boolean NOT NULL DEFAULT false,
  layer1b_ok boolean NOT NULL DEFAULT false,
  layer2_ok boolean NOT NULL DEFAULT false,
  checked_version integer,
  legal_hold boolean NOT NULL DEFAULT false,
  approved_by uuid,
  review_note text CHECK (char_length(review_note) <= 500),
  created_at timestamptz NOT NULL,
  live_at timestamptz,
  expires_at timestamptz,
  decided_at timestamptz,
  reviewed_at timestamptz,
  deleted_at timestamptz,
  purge_after timestamptz,
  -- The only way to be live: every layer passed, or a moderator approved.
  CONSTRAINT posts_live_needs_checks CHECK (
    status <> 'live'
    OR (layer1_ok AND layer1b_ok AND layer2_ok)
    OR approved_by IS NOT NULL),
  CONSTRAINT posts_live_has_times CHECK (status <> 'live' OR (live_at IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE INDEX posts_feed ON gossip.posts (college_id, live_at DESC, id DESC) WHERE status = 'live' AND NOT hidden;
CREATE INDEX posts_author ON gossip.posts (author_id, created_at DESC);
CREATE INDEX posts_review ON gossip.posts (created_at, id) WHERE status = 'held';
CREATE INDEX posts_urgent ON gossip.posts (created_at, id) WHERE urgent AND status IN ('blocked', 'held');
CREATE INDEX posts_hidden ON gossip.posts (created_at, id) WHERE hidden AND status = 'live';
CREATE INDEX posts_pending ON gossip.posts (created_at) WHERE status = 'pending';
CREATE INDEX posts_expiry ON gossip.posts (expires_at) WHERE status = 'live';
CREATE INDEX posts_purge ON gossip.posts (purge_after) WHERE purge_after IS NOT NULL AND NOT legal_hold;
CREATE INDEX posts_rescan ON gossip.posts (checked_version) WHERE status IN ('live', 'pending');

-- One reaction per person per post. Only counts and the viewer's own reaction are ever returned.
CREATE TABLE gossip.reactions (
  post_id uuid NOT NULL REFERENCES gossip.posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  reaction text NOT NULL CHECK (reaction IN ('laugh', 'fire', 'wow', 'coffee', 'eyes')),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX reactions_user ON gossip.reactions (user_id);

-- A report of a post by one person; `weight` is the reporter's standing when they reported.
CREATE TABLE gossip.reports (
  id uuid PRIMARY KEY,
  post_id uuid NOT NULL REFERENCES gossip.posts (id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN (
    'names_someone', 'threat', 'sexual', 'self_harm', 'hate', 'harassment', 'false_claim', 'other')),
  weight numeric(4, 2) NOT NULL CHECK (weight >= 0),
  created_at timestamptz NOT NULL,
  UNIQUE (post_id, reporter_id)
);
CREATE INDEX reports_reporter ON gossip.reports (reporter_id);

-- Admin-managed nicknames: global, with a per-college switch. A nickname that collides with a
-- real name at a college is disabled there and flagged for an admin (ADR 0074).
CREATE TABLE gossip.nicknames (
  id uuid PRIMARY KEY,
  text text NOT NULL CHECK (char_length(text) BETWEEN 2 AND 40),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX nicknames_text ON gossip.nicknames (lower(text));

CREATE TABLE gossip.college_nicknames (
  nickname_id uuid NOT NULL REFERENCES gossip.nicknames (id) ON DELETE CASCADE,
  college_id uuid NOT NULL,
  enabled boolean NOT NULL,
  collision boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (nickname_id, college_id)
);

-- The versioned blocklist (ADR 0073). `norm` is the normalised form the matcher uses.
CREATE TABLE gossip.blocklist_state (
  id smallint PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO gossip.blocklist_state (id, version) VALUES (1, 0);

CREATE TABLE gossip.blocklist_terms (
  id uuid PRIMARY KEY,
  term text NOT NULL CHECK (char_length(term) BETWEEN 1 AND 80),
  norm text NOT NULL CHECK (char_length(norm) BETWEEN 1 AND 80),
  severity text NOT NULL CHECK (severity IN ('block', 'hold')),
  category text NOT NULL CHECK (category IN (
    'threat', 'sexual_violence', 'self_harm', 'hate', 'harassment', 'sexual', 'drugs',
    'accusation', 'misinformation', 'name')),
  lang text NOT NULL DEFAULT 'any' CHECK (lang IN ('any', 'en', 'hi', 'hinglish')),
  whole_word boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  added_version integer NOT NULL,
  removed_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE UNIQUE INDEX blocklist_terms_unique ON gossip.blocklist_terms (norm, category) WHERE active;

-- Per-college rules for roll and enrolment numbers (a regular expression), admin-editable.
CREATE TABLE gossip.college_rules (
  college_id uuid PRIMARY KEY,
  roll_regex text CHECK (char_length(roll_regex) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gossip.settings (
  user_id uuid PRIMARY KEY,
  hide_from_feed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO gossip.nicknames (id, text) VALUES
  (gen_random_uuid(), 'Mr. Maggi'), (gen_random_uuid(), 'Sheru Bhai'),
  (gen_random_uuid(), 'Mr. Coffee'), (gen_random_uuid(), 'Canteen Queen'),
  (gen_random_uuid(), 'Library Ghost'), (gen_random_uuid(), 'Hostel Don'),
  (gen_random_uuid(), 'Chai Wali Didi'), (gen_random_uuid(), 'Backbencher Babu'),
  (gen_random_uuid(), 'Topper Ji'), (gen_random_uuid(), 'Bunk Master'),
  (gen_random_uuid(), 'Proxy King'), (gen_random_uuid(), 'Selfie Rani'),
  (gen_random_uuid(), 'Maggi Point Mafia'), (gen_random_uuid(), 'Night Owl'),
  (gen_random_uuid(), 'Canteen Uncle Fan'), (gen_random_uuid(), 'Lift Ka Bhoot'),
  (gen_random_uuid(), 'Assignment Ninja'), (gen_random_uuid(), 'Exam Warrior'),
  (gen_random_uuid(), 'Gym Bro'), (gen_random_uuid(), 'Silent Coder');

-- Down Migration
DROP SCHEMA gossip CASCADE;
