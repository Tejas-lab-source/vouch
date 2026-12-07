-- Up Migration
-- Phase 22 (ADRs 0095 to 0102): chat games. Expand-only; chat's own tables.
--
-- games: one row per game. At most one open (invited or active) game per conversation. `state`
-- is the public half (any part of it may be shown to either player, through a per-viewer view);
-- `hidden` is the secret half (picks before reveal, a 20 Questions secret, the Two Truths lie,
-- the emoji answer): it never leaves the server except for its owner or through a reveal card,
-- and is emptied when the game ends. The conversation's own retention applies to the row.
CREATE TABLE chat.games (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat.conversations (id) ON DELETE CASCADE,
  game text NOT NULL CHECK (game ~ '^[a-z_]{3,30}$'),
  intensity text NOT NULL CHECK (intensity IN ('chill', 'flirty')),
  deck text NOT NULL CHECK (deck IN ('general', 'campus')),
  lang text NOT NULL CHECK (lang IN ('en', 'hi', 'hinglish')),
  inviter_id uuid NOT NULL,
  invitee_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('invited', 'active', 'ended', 'declined', 'expired')),
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  hidden jsonb NOT NULL DEFAULT '{}'::jsonb,
  ended_reason text CHECK (ended_reason IN ('completed', 'ended', 'closed', 'expired')),
  rounds_done int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  accepted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CHECK (inviter_id <> invitee_id)
);
CREATE UNIQUE INDEX games_one_open ON chat.games (conversation_id)
  WHERE status IN ('invited', 'active');
CREATE INDEX games_conversation_created ON chat.games (conversation_id, created_at DESC);
CREATE INDEX games_invite_expiry ON chat.games (expires_at) WHERE status = 'invited';
CREATE INDEX games_active_touch ON chat.games (updated_at) WHERE status = 'active';
CREATE INDEX games_inviter ON chat.games (inviter_id);
CREATE INDEX games_invitee ON chat.games (invitee_id);

-- Per-person settings. No row = the defaults: flirty off, suggestions on.
CREATE TABLE chat.game_settings (
  user_id uuid PRIMARY KEY,
  flirty boolean NOT NULL DEFAULT false,
  nudges boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The curated decks. A seeded row has a seed_key (stable, so a re-seed never duplicates);
-- college_id null is a generic template, set is one college's Campus Edition prompt.
-- shown/skipped feed the admin "often skipped" list.
CREATE TABLE chat.game_prompts (
  id uuid PRIMARY KEY,
  seed_key text,
  game text NOT NULL CHECK (game ~ '^[a-z_]{3,30}$'),
  kind text NOT NULL CHECK (kind IN ('truth', 'dare', 'pair', 'quiz', 'statement')),
  intensity text NOT NULL CHECK (intensity IN ('chill', 'flirty')),
  deck text NOT NULL CHECK (deck IN ('general', 'campus')),
  lang text NOT NULL CHECK (lang IN ('en', 'hi', 'hinglish')),
  college_id uuid,
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 200),
  options jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  shown int NOT NULL DEFAULT 0 CHECK (shown >= 0),
  skipped int NOT NULL DEFAULT 0 CHECK (skipped >= 0),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (deck = 'campus' OR college_id IS NULL)
);
CREATE UNIQUE INDEX game_prompts_seed_key ON chat.game_prompts (seed_key) WHERE seed_key IS NOT NULL;
CREATE INDEX game_prompts_pool ON chat.game_prompts (game, intensity, deck, lang) WHERE status = 'active';
CREATE INDEX game_prompts_skipped ON chat.game_prompts (skipped DESC) WHERE status = 'active';

-- One row per nudge posted: the weekly cap per conversation and the daily cap per person are
-- counted from here. Ids and times only.
CREATE TABLE chat.game_nudges (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat.conversations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('new_match', 'inactive')),
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX game_nudges_conversation ON chat.game_nudges (conversation_id, sent_at DESC);
CREATE INDEX game_nudges_user ON chat.game_nudges (user_id, sent_at DESC);

-- Down Migration
DROP TABLE chat.game_nudges;
DROP TABLE chat.game_prompts;
DROP TABLE chat.game_settings;
DROP TABLE chat.games;
