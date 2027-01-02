// @ts-check
import { z } from 'zod';
import { MESSAGE_BODY } from '../common/codes.js';
import { Message, ProfileCard } from '../common/entities.js';
import { ErrorBody } from '../common/errors.js';
import { ClientMsgId, ConversationId, MatchId, Seq, Timestamp, Uuidv7 } from '../common/ids.js';
import { GameAction, GameDeck, GameId, GameIntensity, GameLang, GameView } from '../http/games.js';
import { MeetPlan } from '../http/meet.js';

/**
 * Socket.IO contracts (WebSocket transport only). Sockets authenticate with the access JWT in
 * the handshake, ping every 25 s and re-authenticate after a token refresh. Event names follow
 * the event rule: a breaking change becomes `<name>.v2`.
 */

/** Failed ack: the same error body as the REST envelope. */
const AckError = z.strictObject({ ok: z.literal(false), error: ErrorBody });

/**
 * Builds an ack schema: `{ ok: true, ...success }` or `{ ok: false, error }`.
 * @template {z.core.$ZodLooseShape} T
 * @param {T} success
 */
function ack(success) {
  return z.discriminatedUnion('ok', [
    z.strictObject({ ok: z.literal(true), ...success }),
    AckError,
  ]);
}

/** Client → server events, with their payload and (where defined) ack. */
export const CLIENT_EVENTS = Object.freeze({
  'message.send': {
    description:
      'Send a message. Idempotent on (conversationId, clientMsgId): a retry acks the original ' +
      'message. The ack is sent only after the message is committed.',
    payload: z.strictObject({
      conversationId: ConversationId,
      clientMsgId: ClientMsgId,
      kind: z.literal('text').describe('Games post `game` messages themselves; clients send text.'),
      body: z.string().min(MESSAGE_BODY.MIN).max(MESSAGE_BODY.MAX),
    }),
    ack: ack({ clientMsgId: ClientMsgId, seq: Seq, createdAt: Timestamp }),
  },
  'message.read': {
    description: 'Advance the caller’s read cursor to `seq`. Cursors never move backwards.',
    payload: z.strictObject({ conversationId: ConversationId, seq: Seq }),
    ack: null,
  },
  'message.delivered': {
    description: 'Report that messages up to `seq` reached this device.',
    payload: z.strictObject({ conversationId: ConversationId, seq: Seq }),
    ack: null,
  },
  sync: {
    description:
      'After a (re)connect: send the last seq seen per conversation; the ack returns every ' +
      'missed message in seq order. `truncated` means call again with the new cursors.',
    payload: z.strictObject({
      cursors: z
        .array(z.strictObject({ conversationId: ConversationId, lastSeq: z.int().min(0) }))
        .max(200),
    }),
    ack: ack({ messages: z.array(Message).max(500), truncated: z.boolean() }),
  },
  'game.invite': {
    description:
      'Phase 22: invite the other person to a game. Needs the `chat.games.v1` flag, an open ' +
      'conversation and no open game. Flirty needs both people’s setting; Campus needs the same college.',
    payload: z.strictObject({
      conversationId: ConversationId,
      game: GameId,
      intensity: GameIntensity.default('chill'),
      deck: GameDeck.default('general'),
      lang: GameLang.default('en'),
    }),
    ack: ack({ game: GameView }),
  },
  'game.accept': {
    description: 'Phase 22: accept the open invite (only the invited person).',
    payload: z.strictObject({ conversationId: ConversationId, gameId: Uuidv7 }),
    ack: ack({ game: GameView }),
  },
  'game.decline': {
    description: 'Phase 22: decline the invite. The other person sees only "Maybe later".',
    payload: z.strictObject({ conversationId: ConversationId, gameId: Uuidv7 }),
    ack: ack({ game: GameView }),
  },
  'game.turn': {
    description:
      'Phase 22: a turn that is not an answer (choose truth or dare, set a secret, ask).',
    payload: z.strictObject({
      conversationId: ConversationId,
      gameId: Uuidv7,
      action: GameAction.extend({ type: z.enum(['choose', 'set', 'ask']) }),
    }),
    ack: ack({ game: GameView }),
  },
  'game.answer': {
    description:
      'Phase 22: an answer or a guess. Hidden picks stay on the server until the reveal.',
    payload: z.strictObject({
      conversationId: ConversationId,
      gameId: Uuidv7,
      action: GameAction.extend({ type: z.enum(['answer', 'guess']) }),
    }),
    ack: ack({ game: GameView }),
  },
  'game.skip': {
    description: 'Phase 22: skip the current prompt or turn. Never penalised.',
    payload: z.strictObject({ conversationId: ConversationId, gameId: Uuidv7 }),
    ack: ack({ game: GameView }),
  },
  'game.end': {
    description: 'Phase 22: end the game at any time. No score, no penalty.',
    payload: z.strictObject({ conversationId: ConversationId, gameId: Uuidv7 }),
    ack: ack({ game: GameView }),
  },
  'auth.refresh': {
    description:
      'After refreshing the access token, send the new one: the socket stays connected and its ' +
      'expiry moves to the new token’s (Phase 9). It must belong to the same user.',
    payload: z.strictObject({ token: z.string().min(1).max(4096) }),
    ack: ack({ expiresAt: Timestamp }),
  },
});

/** Server → client events. */
export const SERVER_EVENTS = Object.freeze({
  'message.new': {
    description:
      'A new message in one of the caller’s conversations. Reply with `message.delivered`.',
    payload: Message,
  },
  'match.new': {
    description: 'A new match; sent to both users.',
    payload: z.strictObject({
      matchId: MatchId,
      conversationId: ConversationId.nullable(),
      user: ProfileCard.describe('The other user.'),
    }),
  },
  'receipt.updated': {
    description:
      'The other member’s delivered or read cursor moved (Phase 13): your messages up to ' +
      '`deliveredSeq` reached their device, and up to `readSeq` were read. Cursors only. ' +
      '`readSeq` is 0, and read moves send nothing, unless both members share read receipts ' +
      '(Phase 14).',
    payload: z.strictObject({
      conversationId: ConversationId,
      deliveredSeq: z.int().min(0),
      readSeq: z.int().min(0),
    }),
  },
  'conversation.closed': {
    description: 'The conversation can no longer receive messages.',
    payload: z.strictObject({
      conversationId: ConversationId,
      reason: z.enum(['unmatched', 'blocked', 'banned', 'deleted']),
    }),
  },
  'game.update': {
    description:
      'Phase 22: the game changed. Your own view (never the other player’s hidden state); ' +
      'sent to both players, each their own.',
    payload: z.strictObject({ game: GameView }),
  },
  'game.reveal': {
    description:
      'Phase 22: a round or the game was revealed (both answers, the lie, the secret). The same ' +
      'card is also in the chat as a `game` message.',
    payload: z.strictObject({
      conversationId: ConversationId,
      gameId: Uuidv7,
      card: z.record(z.string(), z.unknown()),
    }),
  },
  'game.tip': {
    description:
      'Phase 22: a gentle reminder for the person who received a pushy message in a game: ' +
      'they can always skip or end.',
    payload: z.strictObject({
      conversationId: ConversationId,
      gameId: Uuidv7,
      tip: z.literal('skip_or_end'),
    }),
  },
  'free_now.changed': {
    description:
      'Phase 34: something in Free now changed for you (someone waved at you). Refetch ' +
      '`GET /v1/free-now`. Carries nothing else.',
    payload: z.strictObject({}),
  },
  'meet.update': {
    description:
      'Phase 34: the meeting plan in one of your chats changed. Your own view; sent to both ' +
      'members, each their own. Never a location.',
    payload: z.strictObject({ conversationId: ConversationId, plan: MeetPlan }),
  },
  'auth.expired': {
    description:
      'The access token expired and no valid `auth.refresh` arrived within the grace period; ' +
      'the server disconnects next. Reconnect with a fresh token, then `sync` (Phase 9).',
    payload: z.strictObject({ reason: z.literal('token_expired') }),
  },
  'auth.revoked': {
    description:
      'Phase 15A (ADR 0031): this session was ended on the server; the socket is disconnected ' +
      'next. `signed_in_elsewhere`: the account signed in on another device (one sign-in at a ' +
      'time). Clients sign out locally and say why.',
    payload: z.strictObject({
      reason: z.enum(['signed_in_elsewhere', 'signed_out', 'banned', 'security', 'deleted']),
    }),
  },
  'config.changed': {
    description: 'Flags or limits changed; refetch `GET /v1/config`.',
    payload: z.strictObject({}),
  },
});
