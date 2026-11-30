-- Up Migration
-- Phase 15A, Stage 2 (ADR 0029): a short college name for the card chip ("IIT Bombay").
ALTER TABLE platform.colleges
  ADD COLUMN short_name text CHECK (short_name IS NULL OR char_length(short_name) BETWEEN 1 AND 40);
CREATE OR REPLACE VIEW platform.colleges_v AS
  SELECT id, name, email_domains, cluster_id, city, short_name
  FROM platform.colleges
  WHERE active;

-- Down Migration
DROP VIEW platform.colleges_v;
CREATE VIEW platform.colleges_v AS
  SELECT id, name, email_domains, cluster_id, city
  FROM platform.colleges
  WHERE active;
GRANT SELECT ON platform.colleges_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON platform.colleges_v FROM vouch_platform;
ALTER TABLE platform.colleges DROP COLUMN short_name;
