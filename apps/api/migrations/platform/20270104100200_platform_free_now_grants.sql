-- Up Migration
-- Phase 34 (ADR 0147): the consistency job reads the user-id columns of the Free now and Meet
-- here tables (column-level, ids only). The chat and matching schemas already grant USAGE to
-- vouch_platform for earlier tables.
GRANT SELECT (user_id) ON matching.free_sessions TO vouch_platform;
GRANT SELECT (sender_id, target_id) ON matching.free_waves TO vouch_platform;
GRANT SELECT (user_id) ON chat.meet_statuses TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON chat.meet_statuses FROM vouch_platform;
REVOKE SELECT (sender_id, target_id) ON matching.free_waves FROM vouch_platform;
REVOKE SELECT (user_id) ON matching.free_sessions FROM vouch_platform;
