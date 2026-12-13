-- Up Migration
-- Phase 26, stage A: campuses. A college has one or more campuses (JIIT Noida: Sector 62 and
-- Sector 128, one email domain for both). Every college gets a default campus, so a student at a
-- one-campus college never has to choose. Nothing existing is changed or removed.
CREATE TABLE platform.campuses (
  id uuid PRIMARY KEY,
  college_id uuid NOT NULL REFERENCES platform.colleges (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  slug text NOT NULL CHECK (char_length(slug) <= 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, slug)
);
CREATE INDEX campuses_college ON platform.campuses (college_id);

-- JIIT Noida (student email domain mail.jiit.ac.in), if this database has it: two campuses.
INSERT INTO platform.campuses (id, college_id, name, slug)
SELECT gen_random_uuid(), c.id, v.name, v.slug
FROM platform.colleges c
CROSS JOIN (VALUES ('Sector 62', 'sector-62'), ('Sector 128', 'sector-128')) AS v (name, slug)
WHERE 'mail.jiit.ac.in' = ANY (c.email_domains);

-- Every other college: one default campus.
INSERT INTO platform.campuses (id, college_id, name, slug)
SELECT gen_random_uuid(), c.id, 'Main campus', 'main'
FROM platform.colleges c
WHERE NOT EXISTS (SELECT 1 FROM platform.campuses k WHERE k.college_id = c.id);

-- A college added later gets its campuses at once: JIIT's two sectors, otherwise one default
-- campus (college-add.js --campuses replaces it).
CREATE FUNCTION platform.add_default_campus() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF 'mail.jiit.ac.in' = ANY (NEW.email_domains) THEN
    INSERT INTO platform.campuses (id, college_id, name, slug)
    VALUES (gen_random_uuid(), NEW.id, 'Sector 62', 'sector-62'),
           (gen_random_uuid(), NEW.id, 'Sector 128', 'sector-128');
  ELSE
    INSERT INTO platform.campuses (id, college_id, name, slug)
    VALUES (gen_random_uuid(), NEW.id, 'Main campus', 'main');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER colleges_default_campus AFTER INSERT ON platform.colleges
  FOR EACH ROW EXECUTE FUNCTION platform.add_default_campus();

-- Published view: the campuses of active colleges.
CREATE VIEW platform.campuses_v AS
  SELECT k.id, k.college_id, k.name, k.slug
  FROM platform.campuses k
  JOIN platform.colleges c ON c.id = k.college_id
  WHERE c.active;
GRANT SELECT ON platform.campuses_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON platform.campuses_v FROM vouch_platform;

-- Down Migration
DROP VIEW platform.campuses_v;
DROP TRIGGER colleges_default_campus ON platform.colleges;
DROP FUNCTION platform.add_default_campus();
DROP TABLE platform.campuses;
