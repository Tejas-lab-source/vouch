-- Up Migration
-- Phase 15A, Stage 3 (ADR 0032): Path 2 — ID-card students without a college email.
-- Every image here is encrypted with the PII key before it is stored (`*.enc` objects); the
-- plain uploads are deleted at once.

-- The review gains the Path 2 evidence: the back of the ID, the reference photo and the best
-- liveness frame (only until the decision), the face scores and possible duplicate accounts.
ALTER TABLE safety.verification_reviews
  ADD COLUMN path text NOT NULL DEFAULT 'id_card' CHECK (path IN ('id_card', 'path2')),
  ADD COLUMN id_back_image_key text,
  ADD COLUMN liveness_frame_key text,
  ADD COLUMN face_check_id uuid,
  ADD COLUMN face_similarity numeric(5, 2),
  ADD COLUMN liveness_confidence numeric(5, 2),
  ADD COLUMN dedupe_hits jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN images_sealed boolean NOT NULL DEFAULT false;

-- The reference photo (a clear photo of the face, never shown on the profile): kept with the
-- account, encrypted; the live face check is matched against it.
CREATE TABLE safety.reference_photos (
  user_id uuid PRIMARY KEY,
  object_key text NOT NULL CHECK (object_key LIKE 'verification/%'),
  content_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Face check attempts (no images here; the best frame is a sealed object until the decision).
CREATE TABLE safety.face_checks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  session_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'passed', 'failed')),
  failure text CHECK (failure IN ('liveness', 'no_match', 'expired', 'provider')),
  via_link boolean NOT NULL DEFAULT false,
  liveness_confidence numeric(5, 2),
  similarity numeric(5, 2),
  frame_key text CHECK (frame_key IS NULL OR frame_key LIKE 'verification/%'),
  dedupe_hits jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX face_checks_user ON safety.face_checks (user_id, created_at);
CREATE INDEX face_checks_frames ON safety.face_checks (created_at) WHERE frame_key IS NOT NULL;

-- Face templates in the provider's collection (vectors, not images): one face, one account.
-- A banned user's template stays while the ban lasts (ban evasion), and goes on unban.
CREATE TABLE safety.face_templates (
  face_id text PRIMARY KEY CHECK (char_length(face_id) BETWEEN 1 AND 200),
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX face_templates_user ON safety.face_templates (user_id);

-- Single-use "finish your face check on the web" links (hash only, 15 minutes).
CREATE TABLE safety.face_links (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  user_id uuid NOT NULL,
  face_check_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX face_links_user ON safety.face_links (user_id);

-- Down Migration
DROP TABLE safety.face_links;
DROP TABLE safety.face_templates;
DROP TABLE safety.face_checks;
DROP TABLE safety.reference_photos;
ALTER TABLE safety.verification_reviews DROP COLUMN images_sealed, DROP COLUMN dedupe_hits,
  DROP COLUMN liveness_confidence, DROP COLUMN face_similarity, DROP COLUMN face_check_id,
  DROP COLUMN liveness_frame_key, DROP COLUMN id_back_image_key, DROP COLUMN path;
