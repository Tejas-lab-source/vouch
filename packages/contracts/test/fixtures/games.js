// @ts-check
import * as s from './samples.js';

/** @param {string} name @param {unknown} payload */
const envelope = (name, payload) => ({
  id: 42,
  name,
  version: 1,
  occurredAt: s.TS,
  traceId: 'trace-1',
  payload,
});

const VIEW = {
  gameId: s.ID,
  conversationId: s.ID2,
  game: 'would_you_rather',
  intensity: 'chill',
  deck: 'general',
  lang: 'en',
  status: 'active',
  youAre: 0,
  expiresAt: null,
  endedReason: null,
  step: 'pick',
  round: 0,
  rounds: 5,
  awaiting: 'you',
  tally: 0,
  prompt: { id: 'p1', kind: 'pair', text: 'A / B', options: ['A', 'B'] },
  clue: null,
  asked: 0,
  guesses: 0,
  target: null,
  statements: null,
  mine: { pick: null },
  reveals: [],
  results: null,
  done: false,
};
const badView = { ...VIEW, game: 'chess' };
const gameParams = { valid: [{ id: s.ID }], invalid: [{ id: 'x' }, {}] };
const envelopeOf = { valid: [{ game: VIEW }, { game: null }], invalid: [{ game: badView }, {}] };
const ackOf = {
  valid: [{ ok: true, game: VIEW }],
  invalid: [{ ok: true, game: badView }, { ok: true }],
};
const idsPayload = {
  valid: [{ conversationId: s.ID, gameId: s.ID2 }],
  invalid: [{ conversationId: s.ID }, { conversationId: s.ID, gameId: s.ID2, extra: 1 }],
};
const PROMPT_INPUT = {
  game: 'would_you_rather',
  kind: 'pair',
  intensity: 'chill',
  deck: 'general',
  lang: 'en',
  collegeId: null,
  text: 'Tea / Coffee',
  options: ['Tea', 'Coffee'],
};
const ADMIN_PROMPT = {
  id: s.ID,
  game: 'would_you_rather',
  kind: 'pair',
  intensity: 'chill',
  deck: 'general',
  lang: 'en',
  collegeId: null,
  text: 'Tea / Coffee',
  options: ['Tea', 'Coffee'],
  status: 'active',
  version: 1,
  seeded: true,
  shown: 10,
  skipped: 2,
  skipRate: 0.2,
  updatedAt: s.TS,
};

/** Phase 22 fixtures: HTTP, socket, event and job. @type {Record<string, { valid: unknown[], invalid: unknown[] }>} */
export const gameFixtures = {
  'getConversationGame.params': gameParams,
  'getConversationGame.response': envelopeOf,
  'getConversationGameCatalog.params': gameParams,
  'getConversationGameCatalog.response': {
    valid: [
      {
        games: [{ id: 'truth_or_dare', rounds: 8, description: 'Truths and in-chat dares.' }],
        intensities: ['chill'],
        decks: ['general', 'campus'],
        languages: ['en', 'hi', 'hinglish'],
        invitesLeftToday: 6,
      },
    ],
    invalid: [
      { games: [], intensities: [], decks: ['general'], languages: ['en'], invitesLeftToday: 1 },
    ],
  },
  'inviteToGame.params': gameParams,
  'inviteToGame.body': {
    valid: [
      { game: 'compat_quiz' },
      { game: 'truth_or_dare', intensity: 'flirty', deck: 'campus', lang: 'hi' },
    ],
    invalid: [{ game: 'chess' }, { game: 'compat_quiz', intensity: 'explicit' }, {}],
  },
  'inviteToGame.response': envelopeOf,
  'acceptGame.params': gameParams,
  'acceptGame.response': envelopeOf,
  'declineGame.params': gameParams,
  'declineGame.response': envelopeOf,
  'skipGame.params': gameParams,
  'skipGame.response': envelopeOf,
  'endGame.params': gameParams,
  'endGame.response': envelopeOf,
  'actInGame.params': gameParams,
  'actInGame.body': {
    valid: [
      { type: 'answer', value: 1 },
      { type: 'choose', value: 'dare' },
      { type: 'set', texts: ['a', 'b', 'c'], value: 1 },
      { type: 'guess', text: 'Frozen' },
    ],
    invalid: [
      { type: 'win' },
      { type: 'answer', value: 99 },
      { type: 'set', texts: ['a', 'b'] },
      { type: 'ask', text: '' },
    ],
  },
  'actInGame.response': envelopeOf,
  'getGameSettings.response': {
    valid: [{ flirty: false, nudges: true }],
    invalid: [{ flirty: 'no', nudges: true }, { flirty: false }],
  },
  'putGameSettings.body': {
    valid: [{ flirty: true, nudges: false }],
    invalid: [{ flirty: true }, { flirty: true, nudges: true, extra: 1 }],
  },
  'putGameSettings.response': {
    valid: [{ flirty: true, nudges: false }],
    invalid: [{ flirty: 1, nudges: false }],
  },
  'adminListGamePrompts.query': {
    valid: [{}, { game: 'would_you_rather', sort: 'skipped', status: 'retired' }],
    invalid: [{ sort: 'loudest' }, { game: 'chess' }],
  },
  'adminListGamePrompts.response': {
    valid: [{ items: [ADMIN_PROMPT], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_PROMPT, skipRate: 2 }], nextCursor: null }],
  },
  'adminLintGamePrompt.body': {
    valid: [PROMPT_INPUT],
    invalid: [
      { ...PROMPT_INPUT, text: '' },
      { ...PROMPT_INPUT, options: ['only one'] },
    ],
  },
  'adminLintGamePrompt.response': {
    valid: [
      { ok: true, hits: [] },
      { ok: false, hits: [{ rule: 'place', match: 'hostel' }] },
    ],
    invalid: [{ ok: true }, { ok: 'yes', hits: [] }],
  },
  'adminCreateGamePrompt.body': {
    valid: [PROMPT_INPUT],
    invalid: [{ ...PROMPT_INPUT, deck: 'secret' }],
  },
  'adminCreateGamePrompt.response': {
    valid: [ADMIN_PROMPT],
    invalid: [{ ...ADMIN_PROMPT, status: 'deleted' }],
  },
  'adminUpdateGamePrompt.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminUpdateGamePrompt.body': {
    valid: [PROMPT_INPUT],
    invalid: [{ ...PROMPT_INPUT, kind: 'riddle' }],
  },
  'adminUpdateGamePrompt.response': {
    valid: [ADMIN_PROMPT],
    invalid: [{ ...ADMIN_PROMPT, version: 0 }],
  },
  'adminRetireGamePrompt.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'adminRetireGamePrompt.response': {
    valid: [{ ...ADMIN_PROMPT, status: 'retired' }],
    invalid: [{ ...ADMIN_PROMPT, shown: -1 }],
  },
  'socket.game.invite.payload': {
    valid: [{ conversationId: s.ID, game: 'emoji_movie' }],
    invalid: [
      { conversationId: s.ID, game: 'emoji_movie', intensity: 'explicit' },
      { game: 'emoji_movie' },
    ],
  },
  'socket.game.invite.ack': ackOf,
  'socket.game.accept.payload': idsPayload,
  'socket.game.accept.ack': ackOf,
  'socket.game.decline.payload': idsPayload,
  'socket.game.decline.ack': ackOf,
  'socket.game.turn.payload': {
    valid: [{ conversationId: s.ID, gameId: s.ID2, action: { type: 'choose', value: 'truth' } }],
    invalid: [{ conversationId: s.ID, gameId: s.ID2, action: { type: 'answer', value: 1 } }],
  },
  'socket.game.turn.ack': ackOf,
  'socket.game.answer.payload': {
    valid: [{ conversationId: s.ID, gameId: s.ID2, action: { type: 'answer', value: 0 } }],
    invalid: [{ conversationId: s.ID, gameId: s.ID2, action: { type: 'choose', value: 'truth' } }],
  },
  'socket.game.answer.ack': ackOf,
  'socket.game.skip.payload': idsPayload,
  'socket.game.skip.ack': ackOf,
  'socket.game.end.payload': idsPayload,
  'socket.game.end.ack': ackOf,
  'socket.game.update.payload': { valid: [{ game: VIEW }], invalid: [{ game: badView }, {}] },
  'socket.game.reveal.payload': {
    valid: [{ conversationId: s.ID, gameId: s.ID2, card: { c: 'reveal', same: true } }],
    invalid: [{ conversationId: s.ID, gameId: s.ID2 }],
  },
  'socket.game.tip.payload': {
    valid: [{ conversationId: s.ID, gameId: s.ID2, tip: 'skip_or_end' }],
    invalid: [{ conversationId: s.ID, gameId: s.ID2, tip: 'you are wrong' }],
  },
  'event.chat.game_started.v1': {
    valid: [
      envelope('chat.game_started.v1', {
        gameId: s.ID,
        conversationId: s.ID2,
        game: 'compat_quiz',
        intensity: 'chill',
        deck: 'general',
        userA: s.ID,
        userB: s.ID2,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('chat.game_started.v1', {
        gameId: s.ID,
        conversationId: s.ID2,
        game: 'compat_quiz',
        intensity: 'explicit',
        deck: 'general',
        userA: s.ID,
        userB: s.ID2,
        at: s.TS,
      }),
    ],
  },
  'event.chat.game_ended.v1': {
    valid: [
      envelope('chat.game_ended.v1', {
        gameId: s.ID,
        conversationId: s.ID2,
        game: 'compat_quiz',
        reason: 'ended',
        rounds: 3,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('chat.game_ended.v1', {
        gameId: s.ID,
        conversationId: s.ID2,
        game: 'compat_quiz',
        reason: 'lost',
        rounds: 3,
        at: s.TS,
      }),
      envelope('chat.game_ended.v1', {
        gameId: s.ID,
        conversationId: s.ID2,
        game: 'compat_quiz',
        reason: 'ended',
        rounds: 3,
        at: s.TS,
        answers: ['x'],
      }),
    ],
  },
  'event.chat.game_nudge.v1': {
    valid: [
      envelope('chat.game_nudge.v1', {
        conversationId: s.ID,
        recipientId: s.ID2,
        kind: 'new_match',
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('chat.game_nudge.v1', {
        conversationId: s.ID,
        recipientId: s.ID2,
        kind: 'spam',
        at: s.TS,
      }),
    ],
  },
  'job.chat.gamesSweep': { valid: [{}], invalid: [{ now: 1 }] },
  'job.chat.gameNudges': { valid: [{}], invalid: [{ limit: 5 }] },
};
