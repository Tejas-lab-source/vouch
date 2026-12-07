-- Up Migration
-- Phase 22: the nightly consistency check (platform) looks for rows of deleted users in every
-- module's tables; it may read only the user id columns of the chat game tables.
GRANT SELECT (inviter_id, invitee_id) ON chat.games TO vouch_platform;
GRANT SELECT (user_id) ON chat.game_settings TO vouch_platform;
GRANT SELECT (user_id) ON chat.game_nudges TO vouch_platform;

-- Down Migration
REVOKE SELECT (user_id) ON chat.game_nudges FROM vouch_platform;
REVOKE SELECT (user_id) ON chat.game_settings FROM vouch_platform;
REVOKE SELECT (inviter_id, invitee_id) ON chat.games FROM vouch_platform;
