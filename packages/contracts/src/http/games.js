// @ts-check
import { z } from 'zod';
import { ConversationId, Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Chat games (Phase 22, ADRs 0095 to 0102). A game lives inside a conversation between matched
 * people; the server holds the state and every player is sent only their own view: nothing
 * hidden (a 20 Questions secret, quiz answers, the Two Truths lie, the emoji movie answer) is in
 * any payload before the game reveals it. Game messages are chat messages of kind `game`.
 */

export const GameId = z.enum([
  'truth_or_dare',
  'would_you_rather',
  'this_or_that',
  'two_truths',
  'compat_quiz',
  'never_have_i_ever',
  'emoji_movie',
  'twenty_questions',
  'guess_my_answer',
]);
export const GameIntensity = z
  .enum(['chill', 'flirty'])
  .describe('Chill by default; flirty only when both people turned on "Flirty games".');
export const GameDeck = z
  .enum(['general', 'campus'])
  .describe('Campus Edition prompts are per college and need both people in the same college.');
export const GameLang = z.enum(['en', 'hi', 'hinglish']);
export const GameStatus = z.enum(['invited', 'active', 'ended', 'declined', 'expired']);

const Json = z.record(z.string(), z.unknown());

/** One player's view of a game (`viewOf`). Hidden state of the other player is never in it. */
export const GameView = z.strictObject({
  gameId: Uuidv7,
  conversationId: ConversationId,
  game: GameId,
  intensity: GameIntensity,
  deck: GameDeck,
  lang: GameLang,
  status: GameStatus,
  youAre: z.union([z.literal(0), z.literal(1)]).describe('0 sent the invite, 1 accepted it.'),
  expiresAt: Timestamp.nullable().describe('When an unanswered invite lapses.'),
  endedReason: z.enum(['completed', 'ended', 'closed', 'expired']).nullable(),
  step: z.string().max(20).nullable(),
  round: z.int().min(0),
  rounds: z.int().min(0),
  awaiting: z.enum(['you', 'them', 'both', 'none']),
  tally: z.int().min(0),
  prompt: Json.nullable(),
  clue: z.string().max(80).nullable(),
  asked: z.int().min(0),
  guesses: z.int().min(0),
  target: z.int().min(0).max(1).nullable(),
  statements: z.array(z.string().max(200)).max(3).nullable(),
  questions: z.array(Json).max(20).optional(),
  progress: z.array(z.int().min(0)).max(2).optional(),
  mine: Json.describe('Only this player’s own pending answer or secret.'),
  reveals: z.array(Json).max(30),
  results: z.array(Json).max(20).nullable(),
  done: z.boolean(),
});

export const GameCatalog = z.strictObject({
  games: z.array(
    z.strictObject({
      id: GameId,
      rounds: z.int().min(1).max(30),
      description: z.string().max(200),
    }),
  ),
  intensities: z.array(GameIntensity).min(1).describe('`flirty` only when both enabled it.'),
  decks: z.array(GameDeck).min(1).describe('`campus` only for two people in the same college.'),
  languages: z.array(GameLang).min(1),
  invitesLeftToday: z.int().min(0),
});

export const GameSettings = z.strictObject({
  flirty: z.boolean().describe('Allow Flirty games (both people must turn it on). Off by default.'),
  nudges: z.boolean().describe('Allow one gentle game suggestion now and then. On by default.'),
});

const gamePath = z.strictObject({ id: ConversationId });
const GameEnvelope = z.strictObject({ game: GameView.nullable() });
const gameErrors =
  /** @type {('NOT_FOUND' | 'NOT_A_MEMBER' | 'CONVERSATION_CLOSED' | 'CONFLICT' | 'FORBIDDEN' | 'RATE_LIMITED' | 'VALIDATION_FAILED' | 'FEATURE_DISABLED')[]} */ ([
    'FEATURE_DISABLED',
    'NOT_FOUND',
    'NOT_A_MEMBER',
    'CONVERSATION_CLOSED',
    'CONFLICT',
    'FORBIDDEN',
    'RATE_LIMITED',
    'VALIDATION_FAILED',
  ]);

/** The one action a player takes. Which types a game accepts is the engine's decision. */
export const GameAction = z.strictObject({
  type: z.enum(['choose', 'answer', 'set', 'ask', 'guess']),
  value: z.union([z.int().min(0).max(9), z.enum(['truth', 'dare'])]).optional(),
  text: z.string().trim().min(1).max(200).optional(),
  texts: z.array(z.string().trim().min(1).max(120)).length(3).optional(),
  clue: z.string().min(1).max(80).optional(),
});

export const getConversationGame = defineEndpoint({
  id: 'getConversationGame',
  module: 'chat',
  method: 'GET',
  path: '/v1/conversations/{id}/game',
  auth: 'user',
  summary: 'The open game in a conversation, as the caller sees it (null when none).',
  params: gamePath,
  response: { status: 200, schema: GameEnvelope },
  errors: ['NOT_FOUND', 'NOT_A_MEMBER'],
});

export const getConversationGameCatalog = defineEndpoint({
  id: 'getConversationGameCatalog',
  module: 'chat',
  method: 'GET',
  path: '/v1/conversations/{id}/games',
  auth: 'user',
  summary: 'The games, intensities and decks this pair may use right now.',
  params: gamePath,
  response: { status: 200, schema: GameCatalog },
  errors: ['NOT_FOUND', 'NOT_A_MEMBER', 'FORBIDDEN'],
});

export const inviteToGame = defineEndpoint({
  id: 'inviteToGame',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/game/invite',
  auth: 'user',
  summary: 'Invite the other person to a game (REST fallback of `game.invite`).',
  params: gamePath,
  body: z.strictObject({
    game: GameId,
    intensity: GameIntensity.default('chill'),
    deck: GameDeck.default('general'),
    lang: GameLang.default('en'),
  }),
  idempotency: 'header',
  response: { status: 200, schema: GameEnvelope },
  errors: gameErrors,
});

const decisionEndpoint = (
  /** @type {'accept' | 'decline' | 'skip' | 'end'} */ op,
  /** @type {string} */ summary,
) =>
  defineEndpoint({
    id: `${op}Game`,
    module: 'chat',
    method: 'POST',
    path: `/v1/conversations/{id}/game/${op}`,
    auth: 'user',
    summary,
    params: gamePath,
    idempotency: 'header',
    response: { status: 200, schema: GameEnvelope },
    errors: gameErrors,
  });

export const acceptGame = decisionEndpoint('accept', 'Accept the game invite.');
export const declineGame = decisionEndpoint(
  'decline',
  'Decline the invite. The other person sees only "Maybe later".',
);
export const skipGame = decisionEndpoint(
  'skip',
  'Skip the current prompt or turn. Never penalised.',
);
export const endGame = decisionEndpoint('end', 'End the game at any time. No score, no penalty.');

export const actInGame = defineEndpoint({
  id: 'actInGame',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/game/action',
  auth: 'user',
  summary: 'Take a turn or answer (REST fallback of `game.turn` and `game.answer`).',
  params: gamePath,
  body: GameAction,
  idempotency: 'header',
  response: { status: 200, schema: GameEnvelope },
  errors: gameErrors,
});

export const getGameSettings = defineEndpoint({
  id: 'getGameSettings',
  module: 'chat',
  method: 'GET',
  path: '/v1/me/game-settings',
  auth: 'user',
  summary: 'The caller’s game settings.',
  response: { status: 200, schema: GameSettings },
});

export const putGameSettings = defineEndpoint({
  id: 'putGameSettings',
  module: 'chat',
  method: 'PUT',
  path: '/v1/me/game-settings',
  auth: 'user',
  summary: 'Change Flirty games and game suggestions.',
  body: GameSettings,
  response: { status: 200, schema: GameSettings },
});

// ---- Admin: deck manager (admin role; every write is audited) ---------------------------------

export const AdminGamePrompt = z.strictObject({
  id: Uuidv7,
  game: GameId,
  kind: z.enum(['truth', 'dare', 'pair', 'quiz', 'statement']),
  intensity: GameIntensity,
  deck: GameDeck,
  lang: GameLang,
  collegeId: Uuidv7.nullable().describe(
    'Campus prompts of one college; null is a generic template.',
  ),
  text: z.string().min(1).max(200),
  options: z.array(z.string().min(1).max(80)).min(2).max(6).nullable(),
  status: z.enum(['active', 'retired']),
  version: z.int().min(1),
  seeded: z.boolean(),
  shown: z.int().min(0),
  skipped: z.int().min(0),
  skipRate: z.number().min(0).max(1).describe('skipped / shown; 0 until shown at least once.'),
  updatedAt: Timestamp,
});

export const GamePromptInput = z.strictObject({
  game: GameId,
  kind: z.enum(['truth', 'dare', 'pair', 'quiz', 'statement']),
  intensity: GameIntensity,
  deck: GameDeck,
  lang: GameLang,
  collegeId: Uuidv7.nullable().default(null),
  text: z.string().trim().min(1).max(200),
  options: z.array(z.string().trim().min(1).max(80)).min(2).max(6).nullable().default(null),
});

export const GameLintResult = z.strictObject({
  ok: z.boolean(),
  hits: z.array(z.strictObject({ rule: z.string().max(40), match: z.string().max(60) })).max(50),
});

export const listAdminGamePrompts = defineEndpoint({
  id: 'adminListGamePrompts',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/games/prompts',
  auth: 'admin',
  summary: 'Phase 22: deck prompts with skip statistics (often-skipped first with `sort=skipped`).',
  query: z.strictObject({
    ...PageQuery.shape,
    game: GameId.optional(),
    deck: GameDeck.optional(),
    lang: GameLang.optional(),
    status: z.enum(['active', 'retired']).default('active'),
    sort: z.enum(['newest', 'skipped']).default('newest'),
  }),
  response: { status: 200, schema: page(AdminGamePrompt) },
});

export const lintAdminGamePrompt = defineEndpoint({
  id: 'adminLintGamePrompt',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/games/prompts/lint',
  auth: 'admin',
  summary: 'Phase 22: run the deck linter on a draft prompt without saving it.',
  body: GamePromptInput,
  response: { status: 200, schema: GameLintResult },
});

export const createAdminGamePrompt = defineEndpoint({
  id: 'adminCreateGamePrompt',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/games/prompts',
  auth: 'admin',
  summary: 'Phase 22: add a prompt. The deck linter must pass; a violation is rejected.',
  body: GamePromptInput,
  response: { status: 200, schema: AdminGamePrompt },
  errors: ['VALIDATION_FAILED'],
});

export const updateAdminGamePrompt = defineEndpoint({
  id: 'adminUpdateGamePrompt',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/games/prompts/{id}',
  auth: 'admin',
  summary: 'Phase 22: edit a prompt (new version). The deck linter must pass.',
  params: z.strictObject({ id: Uuidv7 }),
  body: GamePromptInput,
  idempotency: 'path',
  idempotencyField: 'id',
  response: { status: 200, schema: AdminGamePrompt },
  errors: ['NOT_FOUND', 'VALIDATION_FAILED'],
});

export const retireAdminGamePrompt = defineEndpoint({
  id: 'adminRetireGamePrompt',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/games/prompts/{id}/retire',
  auth: 'admin',
  summary: 'Phase 22: retire a prompt. It stops being served within seconds, mid-game included.',
  params: z.strictObject({ id: Uuidv7 }),
  idempotency: 'path',
  idempotencyField: 'id',
  response: { status: 200, schema: AdminGamePrompt },
  errors: ['NOT_FOUND'],
});

export const gameEndpoints = [
  getConversationGame,
  getConversationGameCatalog,
  inviteToGame,
  acceptGame,
  declineGame,
  skipGame,
  endGame,
  actInGame,
  getGameSettings,
  putGameSettings,
  listAdminGamePrompts,
  lintAdminGamePrompt,
  createAdminGamePrompt,
  updateAdminGamePrompt,
  retireAdminGamePrompt,
];
