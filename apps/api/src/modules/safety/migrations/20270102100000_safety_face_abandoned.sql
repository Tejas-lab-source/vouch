-- Up Migration
-- Phase 32 (ADR 0145): a face check whose result was never read (the person closed the page, or
-- the server slept or restarted mid-check) is closed by the minute tick as `abandoned`. It does
-- not count as one of the person's daily attempts (the session still counts towards the daily
-- session limit and FACE_DAILY_CAP), and any frame it reserved is deleted at once.
ALTER TABLE safety.face_checks DROP CONSTRAINT face_checks_failure_check;
ALTER TABLE safety.face_checks
  ADD CONSTRAINT face_checks_failure_check
  CHECK (failure IN ('liveness', 'no_match', 'expired', 'provider', 'abandoned'));
CREATE INDEX face_checks_started ON safety.face_checks (created_at) WHERE status = 'started';

-- Down Migration
DROP INDEX IF EXISTS safety.face_checks_started;
UPDATE safety.face_checks SET failure = 'provider' WHERE failure = 'abandoned';
ALTER TABLE safety.face_checks DROP CONSTRAINT face_checks_failure_check;
ALTER TABLE safety.face_checks
  ADD CONSTRAINT face_checks_failure_check
  CHECK (failure IN ('liveness', 'no_match', 'expired', 'provider'));
