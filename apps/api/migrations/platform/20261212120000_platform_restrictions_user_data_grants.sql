-- Up Migration
-- Phase 18 (ADR 0069): the consistency job checks feature restrictions for deleted accounts
-- (column-level, user ids only).
GRANT SELECT (user_id) ON safety.feature_restrictions TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON safety.feature_restrictions FROM vouch_platform;
