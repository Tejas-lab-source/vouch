-- Up Migration
-- Phase 15A, Stage 4: the consistency job checks the new safety tables for deleted accounts
-- (column-level, user ids only).
GRANT SELECT (user_id) ON safety.warnings TO vouch_platform;
GRANT SELECT (user_id) ON safety.reporter_standing TO vouch_platform;
GRANT SELECT (user_id) ON safety.verification_requests TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON safety.verification_requests FROM vouch_platform;
REVOKE SELECT (user_id) ON safety.reporter_standing FROM vouch_platform;
REVOKE SELECT (user_id) ON safety.warnings FROM vouch_platform;
