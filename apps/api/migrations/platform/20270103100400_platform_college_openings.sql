-- Up Migration
-- Phase 33, Stage 6: a college's opening date, set by an admin. Until then its members can sign
-- up and finish their profile but not see Discover or swipe. No row (the default for every
-- college) means open, as before. Accounts are never made inactive by this table.
CREATE TABLE platform.college_openings (
  college_id uuid PRIMARY KEY REFERENCES platform.colleges (id),
  opens_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Published view: read by the platform (use-case gate, GET /v1/config).
CREATE VIEW platform.college_openings_v AS
  SELECT college_id, opens_at FROM platform.college_openings;
GRANT SELECT ON platform.college_openings_v TO vouch_views;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON platform.college_openings_v FROM vouch_platform;

-- Down Migration
DROP VIEW platform.college_openings_v;
DROP TABLE platform.college_openings;
