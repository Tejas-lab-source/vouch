// @ts-check
import { describe, expect, it } from 'vitest';
import { gameControls, gameErrorKind, parseGameCard } from '../src/games/index.js';

/** @param {object} over */
const view = (over = {}) =>
  /** @type {any} */ ({
    gameId: 'g',
    conversationId: 'c',
    game: 'would_you_rather',
    status: 'active',
    youAre: 0,
    step: 'pick',
    awaiting: 'you',
    prompt: { o: ['a', 'b'] },
    done: false,
    ...over,
  });

describe('games client rules (Phase 22)', () => {
  it('Skip and End are always available while a game is active, whoever is up', () => {
    for (const awaiting of ['you', 'them', 'both']) {
      const c = gameControls(view({ awaiting }));
      expect(c.canSkip && c.canEnd, awaiting).toBe(true);
    }
  });

  it('nothing is offered for a finished, declined or lapsed game; an invite shows accept/decline to the invitee only', () => {
    expect(gameControls(null).mode).toBe('none');
    expect(gameControls(view({ done: true })).mode).toBe('none');
    expect(gameControls(view({ status: 'declined' })).mode).toBe('none');
    expect(gameControls(view({ status: 'expired' })).mode).toBe('none');
    expect(gameControls(view({ status: 'invited', youAre: 1 })).mode).toBe('invitee');
    const inviter = gameControls(view({ status: 'invited', youAre: 0 }));
    expect(inviter).toMatchObject({ mode: 'inviter', canEnd: true, canSkip: false });
  });

  it('each step asks for exactly one kind of input', () => {
    const input = (/** @type {object} */ o) => gameControls(view(o)).input;
    expect(input({})).toBe('choice');
    expect(input({ game: 'truth_or_dare', step: 'choose' })).toBe('truth_dare');
    expect(input({ game: 'truth_or_dare', step: 'respond' })).toBe('answer');
    expect(input({ game: 'two_truths', step: 'write' })).toBe('statements');
    expect(input({ game: 'two_truths', step: 'guess' })).toBe('lie');
    expect(input({ game: 'emoji_movie', step: 'clue' })).toBe('clue');
    expect(input({ game: 'emoji_movie', step: 'guess' })).toBe('guess');
    expect(input({ game: 'twenty_questions', step: 'secret' })).toBe('secret');
    expect(input({ game: 'twenty_questions', step: 'ask' })).toBe('ask');
    expect(input({ game: 'twenty_questions', step: 'answer' })).toBe('yes_no');
    expect(input({ game: 'compat_quiz', step: 'answer' })).toBe('choice');
    expect(input({ awaiting: 'them' })).toBe('none');
  });

  it('a card that is not JSON, or has no kind, is ignored instead of breaking the chat', () => {
    expect(parseGameCard('{"c":"reveal","r":1}')).toMatchObject({ c: 'reveal' });
    expect(parseGameCard('nope')).toBeNull();
    expect(parseGameCard('{"x":1}')).toBeNull();
    expect(parseGameCard('null')).toBeNull();
  });

  it('error kinds never say why a person could not play', () => {
    expect(gameErrorKind({ code: 'RATE_LIMITED' })).toBe('rate');
    expect(gameErrorKind({ code: 'FORBIDDEN' })).toBe('unavailable');
    expect(gameErrorKind({ code: 'CONVERSATION_CLOSED' })).toBe('closed');
    expect(gameErrorKind(new Error('x'))).toBe('error');
  });
});
