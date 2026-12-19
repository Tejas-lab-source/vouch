-- Up Migration
-- Phase 27: the deck seed stored `options` as a JSON string ("[\"a\",\"b\"]") instead of a
-- jsonb array, because it was JSON-encoded twice. Decode those rows in place. Data repair only:
-- no schema change, idempotent (only string scalars are touched), safe while the API runs.
UPDATE chat.game_prompts
SET options = (options #>> '{}')::jsonb
WHERE jsonb_typeof(options) = 'string';

ALTER TABLE chat.game_prompts
  ADD CONSTRAINT game_prompts_options_array
  CHECK (options IS NULL OR jsonb_typeof(options) = 'array') NOT VALID;
ALTER TABLE chat.game_prompts VALIDATE CONSTRAINT game_prompts_options_array;

-- Down Migration
ALTER TABLE chat.game_prompts DROP CONSTRAINT game_prompts_options_array;
