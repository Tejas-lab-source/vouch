-- Up Migration
-- Phase 26, stage A: a student's campus. Nullable: it is set at sign-up when the college has one
-- campus (trigger below), chosen once by the student when it has several, and changed later only
-- through a staff-approved request (no campus hopping). Nothing existing is changed.
ALTER TABLE identity.users ADD COLUMN campus_id uuid;
CREATE INDEX users_campus ON identity.users (campus_id) WHERE campus_id IS NOT NULL;

-- A new account at a one-campus college gets that campus straight away.
CREATE FUNCTION identity.default_campus() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.campus_id IS NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(k.id))[1] END INTO NEW.campus_id
    FROM platform.campuses_v k WHERE k.college_id = NEW.college_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER users_default_campus BEFORE INSERT ON identity.users
  FOR EACH ROW EXECUTE FUNCTION identity.default_campus();

-- "Change campus" requests: one pending per person; staff approve or reject.
CREATE TABLE identity.campus_change_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  from_campus_id uuid,
  to_campus_id uuid NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  note text CHECK (char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'pending') = (reviewed_at IS NULL) OR status = 'cancelled')
);
CREATE UNIQUE INDEX campus_change_one_pending ON identity.campus_change_requests (user_id)
  WHERE status = 'pending';
CREATE INDEX campus_change_queue ON identity.campus_change_requests (created_at, id)
  WHERE status = 'pending';

-- Down Migration
DROP TABLE identity.campus_change_requests;
DROP TRIGGER users_default_campus ON identity.users;
DROP FUNCTION identity.default_campus();
DROP INDEX identity.users_campus;
ALTER TABLE identity.users DROP COLUMN campus_id;
