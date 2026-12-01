-- Up Migration
-- Phase 15B (ADRs 0043–0045): clubs, club access, posts and the feed. Posters are normal users
-- with a grant (never staff accounts); no feed or club response names a poster.
CREATE SCHEMA clubs;
GRANT USAGE ON SCHEMA clubs TO vouch_clubs;
ALTER DEFAULT PRIVILEGES IN SCHEMA clubs
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vouch_clubs;

CREATE TABLE clubs.clubs (
  id uuid PRIMARY KEY,
  -- Null only for the official Vouch club (staff posts, every college).
  college_id uuid,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  name_normalised text NOT NULL CHECK (char_length(name_normalised) BETWEEN 1 AND 80),
  category text NOT NULL CHECK (category IN ('debate', 'dance', 'music', 'drama', 'tech', 'sports',
    'cultural', 'literary', 'social_service', 'other')),
  about text NOT NULL DEFAULT '' CHECK (char_length(about) <= 1000),
  instagram_url text CHECK (instagram_url IS NULL OR instagram_url ~ '^https://'),
  website_url text CHECK (website_url IS NULL OR website_url ~ '^https://'),
  logo_upload_id uuid,
  logo_key400 text,
  logo_key1080 text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden')),
  hidden_reason text CHECK (char_length(hidden_reason) <= 500),
  -- Disabled by a report (disable first, ADR 0041), separately from a staff hide.
  disabled_at timestamptz,
  official boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (official OR college_id IS NOT NULL)
);
CREATE UNIQUE INDEX clubs_name_per_college ON clubs.clubs
  (COALESCE(college_id, '00000000-0000-0000-0000-000000000000'::uuid), name_normalised);
CREATE INDEX clubs_college ON clubs.clubs (college_id, status);

-- The official Vouch club: fixed id, staff only.
INSERT INTO clubs.clubs (id, college_id, name, name_normalised, category, about, official)
VALUES ('01900000-0000-7000-8000-00000000c1b0', NULL, 'Vouch', 'vouch', 'other',
  'News and events from the Vouch team.', true);

-- A request for club access: an existing club of the requester's college, or a new one.
CREATE TABLE clubs.access_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  college_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'new' CHECK (kind IN ('new', 'renewal')),
  club_id uuid REFERENCES clubs.clubs (id),
  proposed_name text CHECK (char_length(proposed_name) BETWEEN 2 AND 80),
  proposed_category text,
  proposed_about text CHECK (char_length(proposed_about) <= 1000),
  proposed_logo_upload_id uuid,
  role_in_club text NOT NULL CHECK (char_length(role_in_club) BETWEEN 2 AND 80),
  club_link text NOT NULL CHECK (club_link ~ '^https://' AND char_length(club_link) <= 300),
  -- The faculty coordinator's name and email, sealed with the PII key; deleted with the proof.
  coordinator_enc bytea,
  proof_key text CHECK (proof_key IS NULL OR proof_key LIKE 'verification/club-proof/%'),
  guidelines_version text NOT NULL CHECK (char_length(guidelines_version) BETWEEN 1 AND 40),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decision_reason text CHECK (char_length(decision_reason) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  -- When the proof and coordinator data go (CLUB_PROOF_RETENTION_DAYS after the decision).
  purge_evidence_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- An existing club, or a proposed one (which gets its club id when approved).
  CHECK (club_id IS NOT NULL OR proposed_name IS NOT NULL),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
CREATE UNIQUE INDEX access_requests_one_open ON clubs.access_requests (user_id)
  WHERE status = 'pending';
CREATE INDEX access_requests_queue ON clubs.access_requests (status, created_at);
CREATE INDEX access_requests_purge ON clubs.access_requests (purge_evidence_after)
  WHERE purge_evidence_after IS NOT NULL;

-- A poster's grant for one club. At most CLUB_MAX_POSTERS active per club (checked under a lock).
CREATE TABLE clubs.grants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  club_id uuid NOT NULL REFERENCES clubs.clubs (id),
  request_id uuid REFERENCES clubs.access_requests (id),
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  reminded_at timestamptz,
  ended_at timestamptz,
  end_reason text CHECK (end_reason IN ('expired', 'graduation', 'banned', 'deleted', 'revoked',
    'renewed')),
  ended_by uuid,
  CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
  CHECK (expires_at > starts_at)
);
CREATE UNIQUE INDEX grants_one_active ON clubs.grants (user_id, club_id) WHERE ended_at IS NULL;
CREATE INDEX grants_club_active ON clubs.grants (club_id) WHERE ended_at IS NULL;
CREATE INDEX grants_expiry ON clubs.grants (expires_at) WHERE ended_at IS NULL;

-- Which version of the club posting guidelines each requester accepted, and when.
CREATE TABLE clubs.guideline_acceptances (
  user_id uuid NOT NULL,
  version text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, version)
);

CREATE TABLE clubs.posts (
  id uuid PRIMARY KEY,
  club_id uuid NOT NULL REFERENCES clubs.clubs (id),
  -- Denormalised from the club for the feed indexes (null for the Vouch club).
  college_id uuid,
  category text NOT NULL,
  -- Exactly one author: a poster (a user with a grant) or a staff member. Never exposed to users.
  author_user_id uuid,
  author_staff_id uuid,
  kind text NOT NULL CHECK (kind IN ('event', 'update')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  links jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(links) = 'array'),
  event_title text CHECK (char_length(event_title) BETWEEN 2 AND 120),
  starts_at timestamptz,
  ends_at timestamptz,
  venue text CHECK (char_length(venue) <= 160),
  city text CHECK (char_length(city) <= 80),
  registration_url text CHECK (registration_url IS NULL OR registration_url ~ '^https://'),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'college')),
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'in_review', 'published', 'held', 'rejected')),
  review_reasons text[] NOT NULL DEFAULT '{}',
  review_reason text CHECK (char_length(review_reason) <= 500),
  published_at timestamptz,
  disabled_at timestamptz,
  hidden_at timestamptz,
  hidden_reason text CHECK (char_length(hidden_reason) <= 500),
  deleted_at timestamptz,
  deleted_by_staff uuid,
  delete_reason text CHECK (char_length(delete_reason) <= 500),
  purge_after timestamptz,
  interest_count int NOT NULL DEFAULT 0 CHECK (interest_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((author_user_id IS NULL) <> (author_staff_id IS NULL)),
  CHECK ((kind = 'event') = (event_title IS NOT NULL AND starts_at IS NOT NULL)),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at),
  CHECK ((deleted_at IS NULL) = (purge_after IS NULL))
);
-- The feed (ADR 0045): partial indexes on what is visible.
CREATE INDEX posts_events_college ON clubs.posts (college_id, starts_at, id)
  WHERE kind = 'event' AND status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL
    AND deleted_at IS NULL;
CREATE INDEX posts_events_all ON clubs.posts (starts_at, id)
  WHERE kind = 'event' AND audience = 'all' AND status = 'published' AND disabled_at IS NULL
    AND hidden_at IS NULL AND deleted_at IS NULL;
CREATE INDEX posts_updates_college ON clubs.posts (college_id, published_at DESC, id DESC)
  WHERE kind = 'update' AND status = 'published' AND disabled_at IS NULL AND hidden_at IS NULL
    AND deleted_at IS NULL;
CREATE INDEX posts_updates_all ON clubs.posts (published_at DESC, id DESC)
  WHERE kind = 'update' AND audience = 'all' AND status = 'published' AND disabled_at IS NULL
    AND hidden_at IS NULL AND deleted_at IS NULL;
CREATE INDEX posts_club ON clubs.posts (club_id, created_at DESC);
CREATE INDEX posts_review ON clubs.posts (status, created_at) WHERE status = 'in_review';
CREATE INDEX posts_author ON clubs.posts (author_user_id) WHERE author_user_id IS NOT NULL;
CREATE INDEX posts_purge ON clubs.posts (purge_after) WHERE purge_after IS NOT NULL;

CREATE TABLE clubs.post_images (
  post_id uuid NOT NULL REFERENCES clubs.posts (id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 5),
  upload_id uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'approved',
    'in_review', 'rejected')),
  key400 text,
  key1080 text,
  disabled_at timestamptz,
  PRIMARY KEY (post_id, position)
);

-- Every version of a post (created, edited), for staff only. Append-only.
CREATE TABLE clubs.post_edits (
  id uuid PRIMARY KEY,
  post_id uuid NOT NULL REFERENCES clubs.posts (id) ON DELETE CASCADE,
  editor_user_id uuid,
  editor_staff_id uuid,
  snapshot jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((editor_user_id IS NULL) <> (editor_staff_id IS NULL))
);
CREATE INDEX post_edits_post ON clubs.post_edits (post_id, at);
REVOKE UPDATE ON clubs.post_edits FROM vouch_clubs;

CREATE TABLE clubs.interests (
  post_id uuid NOT NULL REFERENCES clubs.posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX interests_user ON clubs.interests (user_id, created_at DESC);

-- "Hide this club" (a per-user mute; posters are anonymous, so there is no blocking).
CREATE TABLE clubs.mutes (
  user_id uuid NOT NULL,
  club_id uuid NOT NULL REFERENCES clubs.clubs (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, club_id)
);

-- Pins (admins): up to FEED_MAX_PINS for everyone, and up to that many per college.
CREATE TABLE clubs.pins (
  post_id uuid PRIMARY KEY REFERENCES clubs.posts (id) ON DELETE CASCADE,
  scope_college_id uuid,
  pinned_by uuid NOT NULL,
  pinned_at timestamptz NOT NULL DEFAULT now()
);

-- Approved club images (post images and logos), recorded when media approves them: a post or a
-- new club may be created after its images were approved.
CREATE TABLE clubs.approved_images (
  upload_id uuid PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('post_image', 'club_logo')),
  status text NOT NULL CHECK (status IN ('approved', 'rejected')),
  key400 text,
  key1080 text,
  at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP SCHEMA clubs CASCADE;
