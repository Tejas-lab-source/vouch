-- Up Migration
-- Phase 25 (ADRs 0123, 0124, 0127, 0128): likes, saves and follows for the redesigned feed,
-- image sizes and dominant colours for placeholders, and a demo marker for demo clubs. No view
-- ever lists who liked, saved or followed.
CREATE TABLE clubs.post_likes (
  post_id uuid NOT NULL REFERENCES clubs.posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX post_likes_user ON clubs.post_likes (user_id, created_at DESC);
ALTER TABLE clubs.posts ADD COLUMN like_count int NOT NULL DEFAULT 0 CHECK (like_count >= 0);

CREATE TABLE clubs.post_saves (
  post_id uuid NOT NULL REFERENCES clubs.posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX post_saves_user ON clubs.post_saves (user_id, created_at DESC);

CREATE TABLE clubs.follows (
  club_id uuid NOT NULL REFERENCES clubs.clubs (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX follows_user ON clubs.follows (user_id, created_at DESC);

-- {width, height, color} of the 1080 variant, for new uploads only (ADR 0127).
ALTER TABLE clubs.approved_images ADD COLUMN meta jsonb;
ALTER TABLE clubs.post_images ADD COLUMN meta jsonb;

-- Demo clubs (scripts/demo-data.js) never appear in suggestions or stories.
ALTER TABLE clubs.clubs ADD COLUMN demo boolean NOT NULL DEFAULT false;
UPDATE clubs.clubs SET demo = true WHERE NOT official AND about LIKE '%Demo club.';

-- Down Migration
ALTER TABLE clubs.clubs DROP COLUMN demo;
ALTER TABLE clubs.post_images DROP COLUMN meta;
ALTER TABLE clubs.approved_images DROP COLUMN meta;
DROP TABLE clubs.follows;
DROP TABLE clubs.post_saves;
ALTER TABLE clubs.posts DROP COLUMN like_count;
DROP TABLE clubs.post_likes;
