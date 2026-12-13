-- Up Migration
-- Phase 26 (stage C): club pages on the existing Phase 15B tables (owner: no new club, post or
-- follow tables, no copying of posts). Every change is additive or keeps the old value, so the
-- Down section restores the Phase 15B shape without losing a row.

-- Clubs: campus, slug, page details, faculty coordinator (a name only, never an account),
-- counters. Status: hidden → suspended, plus unclaimed (created by staff, waiting for a claim).
ALTER TABLE clubs.clubs
  ADD COLUMN campus_id uuid,
  ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 60),
  ADD COLUMN legacy_category text,
  ADD COLUMN recruiting boolean NOT NULL DEFAULT false,
  ADD COLUMN how_to_join text NOT NULL DEFAULT '' CHECK (char_length(how_to_join) <= 1000),
  ADD COLUMN founded_year int CHECK (founded_year BETWEEN 1800 AND 2100),
  ADD COLUMN cover_upload_id uuid,
  ADD COLUMN cover_key400 text,
  ADD COLUMN cover_key1080 text,
  ADD COLUMN faculty_name text CHECK (char_length(faculty_name) BETWEEN 2 AND 80),
  ADD COLUMN faculty_dept text CHECK (char_length(faculty_dept) BETWEEN 2 AND 80),
  ADD COLUMN faculty_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN follower_count int NOT NULL DEFAULT 0 CHECK (follower_count >= 0),
  ADD COLUMN post_count int NOT NULL DEFAULT 0 CHECK (post_count >= 0);

ALTER TABLE clubs.clubs DROP CONSTRAINT clubs_status_check;
UPDATE clubs.clubs SET status = 'suspended' WHERE status = 'hidden';
ALTER TABLE clubs.clubs ADD CONSTRAINT clubs_status_check
  CHECK (status IN ('unclaimed', 'active', 'suspended'));

-- Categories (owner decision O8): dance, music → dance_music; drama → cultural; debate →
-- literary. The old value stays in legacy_category.
ALTER TABLE clubs.clubs DROP CONSTRAINT clubs_category_check;
UPDATE clubs.clubs SET legacy_category = category,
    category = CASE category WHEN 'dance' THEN 'dance_music' WHEN 'music' THEN 'dance_music'
      WHEN 'drama' THEN 'cultural' WHEN 'debate' THEN 'literary' END
  WHERE category IN ('dance', 'music', 'drama', 'debate');
UPDATE clubs.posts SET category = CASE category WHEN 'dance' THEN 'dance_music'
    WHEN 'music' THEN 'dance_music' WHEN 'drama' THEN 'cultural' WHEN 'debate' THEN 'literary' END
  WHERE category IN ('dance', 'music', 'drama', 'debate');
ALTER TABLE clubs.clubs ADD CONSTRAINT clubs_category_check
  CHECK (category IN ('tech', 'cultural', 'dance_music', 'sports', 'literary', 'entrepreneurship',
    'social_service', 'other'));

-- Campus: a club of a one-campus college belongs to that campus; elsewhere it stays college-wide
-- (null) until staff set one.
UPDATE clubs.clubs c SET campus_id = (SELECT p.id FROM platform.campuses p
    WHERE p.college_id = c.college_id)
  WHERE c.college_id IS NOT NULL
    AND (SELECT count(*) FROM platform.campuses p WHERE p.college_id = c.college_id) = 1;

-- Slugs from the name, unique per college and campus (the end of the id is added on a clash).
CREATE FUNCTION clubs.slugify(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(NULLIF(trim(BOTH '-' FROM left(trim(BOTH '-' FROM
    regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')), 50)), ''), 'club')
$$;
WITH named AS (
  SELECT id, clubs.slugify(name) AS base,
    row_number() OVER (PARTITION BY college_id, campus_id, clubs.slugify(name)
      ORDER BY created_at, id) AS n
  FROM clubs.clubs
)
UPDATE clubs.clubs c SET slug = CASE WHEN named.n = 1 THEN named.base
    ELSE named.base || '-' || right(replace(c.id::text, '-', ''), 6) END
  FROM named WHERE named.id = c.id;
ALTER TABLE clubs.clubs ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX clubs_slug_per_campus ON clubs.clubs (
  COALESCE(college_id, '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), slug);
CREATE INDEX clubs_campus ON clubs.clubs (college_id, campus_id, status);
-- New clubs get a slug from the name when none is given (every insert path, scripts included).
CREATE FUNCTION clubs.default_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := clubs.slugify(NEW.name);
    IF EXISTS (SELECT 1 FROM clubs.clubs c
        WHERE COALESCE(c.college_id, '00000000-0000-0000-0000-000000000000'::uuid)
            = COALESCE(NEW.college_id, '00000000-0000-0000-0000-000000000000'::uuid)
          AND COALESCE(c.campus_id, '00000000-0000-0000-0000-000000000000'::uuid)
            = COALESCE(NEW.campus_id, '00000000-0000-0000-0000-000000000000'::uuid)
          AND c.slug = NEW.slug) THEN
      NEW.slug := NEW.slug || '-' || right(replace(NEW.id::text, '-', ''), 6);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clubs_default_slug BEFORE INSERT ON clubs.clubs
  FOR EACH ROW EXECUTE FUNCTION clubs.default_slug();

-- Members (owner: built on grants, yearly expiry kept, decision O6): admin or editor, with a
-- title shown on the Team tab. Every Phase 15B grant is a club head, so an admin; the title is
-- the role they gave in their access request.
ALTER TABLE clubs.grants
  ADD COLUMN role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'editor')),
  ADD COLUMN title text CHECK (char_length(title) BETWEEN 2 AND 80);
UPDATE clubs.grants g SET title = r.role_in_club
  FROM clubs.access_requests r WHERE r.id = g.request_id;

-- Follows: the bell (new posts notify only when on).
ALTER TABLE clubs.follows ADD COLUMN notify boolean NOT NULL DEFAULT false;

-- Posts: the announcement style (still kind 'update', so the feed is unchanged).
ALTER TABLE clubs.posts ADD COLUMN announcement boolean NOT NULL DEFAULT false;

-- Pins: the existing table also holds a club-page pin (one per club), next to staff feed pins.
ALTER TABLE clubs.pins
  ADD COLUMN kind text NOT NULL DEFAULT 'feed' CHECK (kind IN ('feed', 'club')),
  ADD COLUMN scope_club_id uuid REFERENCES clubs.clubs (id),
  ADD CHECK ((kind = 'club') = (scope_club_id IS NOT NULL));
ALTER TABLE clubs.pins DROP CONSTRAINT pins_pkey;
ALTER TABLE clubs.pins ADD PRIMARY KEY (post_id, kind);
CREATE UNIQUE INDEX pins_one_per_club ON clubs.pins (scope_club_id) WHERE kind = 'club';

-- Counters, kept in the same transaction as the change by triggers.
CREATE FUNCTION clubs.count_followers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE clubs.clubs SET follower_count = follower_count + 1 WHERE id = NEW.club_id;
  ELSE
    UPDATE clubs.clubs SET follower_count = GREATEST(follower_count - 1, 0) WHERE id = OLD.club_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER follows_count AFTER INSERT OR DELETE ON clubs.follows
  FOR EACH ROW EXECUTE FUNCTION clubs.count_followers();

CREATE FUNCTION clubs.recount_posts(club uuid) RETURNS void LANGUAGE sql AS $$
  UPDATE clubs.clubs SET post_count = (SELECT count(*) FROM clubs.posts p
      WHERE p.club_id = club AND p.status = 'published' AND p.disabled_at IS NULL
        AND p.hidden_at IS NULL AND p.deleted_at IS NULL)
    WHERE id = club
$$;
CREATE FUNCTION clubs.count_posts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM clubs.recount_posts(OLD.club_id); END IF;
  IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW.club_id IS DISTINCT FROM OLD.club_id) THEN
    PERFORM clubs.recount_posts(NEW.club_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER posts_count
  AFTER INSERT OR DELETE OR UPDATE OF club_id, status, disabled_at, hidden_at, deleted_at
  ON clubs.posts FOR EACH ROW EXECUTE FUNCTION clubs.count_posts();

UPDATE clubs.clubs c SET follower_count = (SELECT count(*) FROM clubs.follows f
  WHERE f.club_id = c.id);
SELECT clubs.recount_posts(id) FROM clubs.clubs;

-- Down Migration
DROP TRIGGER posts_count ON clubs.posts;
DROP FUNCTION clubs.count_posts();
DROP FUNCTION clubs.recount_posts(uuid);
DROP TRIGGER follows_count ON clubs.follows;
DROP FUNCTION clubs.count_followers();

DELETE FROM clubs.pins WHERE kind = 'club';
DROP INDEX clubs.pins_one_per_club;
ALTER TABLE clubs.pins DROP CONSTRAINT pins_pkey;
ALTER TABLE clubs.pins ADD PRIMARY KEY (post_id);
ALTER TABLE clubs.pins DROP COLUMN scope_club_id, DROP COLUMN kind;

ALTER TABLE clubs.posts DROP COLUMN announcement;
ALTER TABLE clubs.follows DROP COLUMN notify;
ALTER TABLE clubs.grants DROP COLUMN title, DROP COLUMN role;

DROP TRIGGER clubs_default_slug ON clubs.clubs;
DROP FUNCTION clubs.default_slug();
DROP INDEX clubs.clubs_campus;
DROP INDEX clubs.clubs_slug_per_campus;
DROP FUNCTION clubs.slugify(text);

ALTER TABLE clubs.clubs DROP CONSTRAINT clubs_category_check;
UPDATE clubs.posts p SET category = COALESCE(c.legacy_category,
    CASE p.category WHEN 'dance_music' THEN 'dance' WHEN 'entrepreneurship' THEN 'other'
      ELSE p.category END)
  FROM clubs.clubs c WHERE c.id = p.club_id AND p.category IN ('dance_music', 'entrepreneurship',
    'cultural', 'literary');
UPDATE clubs.clubs SET category = COALESCE(legacy_category,
    CASE category WHEN 'dance_music' THEN 'dance' WHEN 'entrepreneurship' THEN 'other'
      ELSE category END)
  WHERE category IN ('dance_music', 'entrepreneurship', 'cultural', 'literary');
ALTER TABLE clubs.clubs ADD CONSTRAINT clubs_category_check
  CHECK (category IN ('debate', 'dance', 'music', 'drama', 'tech', 'sports', 'cultural',
    'literary', 'social_service', 'other'));

ALTER TABLE clubs.clubs DROP CONSTRAINT clubs_status_check;
UPDATE clubs.clubs SET status = 'hidden' WHERE status IN ('suspended', 'unclaimed');
ALTER TABLE clubs.clubs ADD CONSTRAINT clubs_status_check CHECK (status IN ('active', 'hidden'));

ALTER TABLE clubs.clubs
  DROP COLUMN post_count, DROP COLUMN follower_count, DROP COLUMN faculty_verified,
  DROP COLUMN faculty_dept, DROP COLUMN faculty_name, DROP COLUMN cover_key1080,
  DROP COLUMN cover_key400, DROP COLUMN cover_upload_id, DROP COLUMN founded_year,
  DROP COLUMN how_to_join, DROP COLUMN recruiting, DROP COLUMN legacy_category, DROP COLUMN slug,
  DROP COLUMN campus_id;
