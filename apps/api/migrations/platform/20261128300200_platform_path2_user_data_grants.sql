-- Up Migration
-- Phase 15A: the consistency job checks the new Path 2 tables for deleted accounts
-- (column-level, user ids only; ADR 0032).
GRANT SELECT (user_id) ON safety.reference_photos TO vouch_platform;
GRANT SELECT (user_id) ON safety.face_checks TO vouch_platform;
GRANT SELECT (user_id) ON safety.face_links TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON safety.face_links FROM vouch_platform;
REVOKE SELECT (user_id) ON safety.face_checks FROM vouch_platform;
REVOKE SELECT (user_id) ON safety.reference_photos FROM vouch_platform;
