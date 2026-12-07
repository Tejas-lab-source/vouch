// @ts-check
import { describe, expect, it } from 'vitest';
import { GAME_IDS, GAMES } from '../../../src/modules/chat/domain/games/catalog.js';
import {
  act,
  begin,
  GameError,
  pickPrompt,
  viewOf,
} from '../../../src/modules/chat/domain/games/engine.js';

/** A deterministic deck: every prompt kind has 60 prompts. */
const pool = ['truth', 'dare', 'pair', 'quiz', 'statement'].flatMap((kind) =>
  Array.from({ length: 60 }, (_, i) => ({
    id: `${kind}-${i}`,
    kind,
    text: `${kind} ${i}`,
    options: kind === 'pair' ? ['A', 'B'] : kind === 'quiz' ? ['x', 'y', 'z'] : undefined,
  })),
);
const io = {
  draw: (
    /** @type {readonly string[]} */ kinds,
    /** @type {string} */ seed,
    /** @type {readonly string[]} */ used,
  ) => pickPrompt(pool, kinds, seed, used),
};
/** @param {string} g */
const start = (g) =>
  begin(
    {
      state: { g, seed: `seed-${g}`, intensity: 'chill', deck: 'general', lang: 'en' },
      hidden: {},
    },
    io,
  );
/** @param {any} game @param {any} action @param {number} slot */
const step = (game, action, slot) => act(game, action, slot, io);
const cardTypes = (/** @type {any} */ s) => s.cards.map((/** @type {any} */ c) => c.c);

describe('catalog', () => {
  it('has the nine games', () => {
    expect(GAME_IDS).toHaveLength(9);
    expect(Object.keys(GAMES)).toEqual(
      expect.arrayContaining(['truth_or_dare', 'compat_quiz', 'twenty_questions']),
    );
  });
});

describe('truth or dare', () => {
  it('alternates turns, serves a truth or a dare, and ends after the rounds', () => {
    let g = start('truth_or_dare');
    expect(g.state.turn).toBe(0);
    expect(() => step(g, { type: 'choose', value: 'truth' }, 1)).toThrow(GameError);
    g = step(g, { type: 'choose', value: 'dare' }, 0);
    expect(g.cards[0]).toMatchObject({ c: 'prompt', k: 'dare', u: 0 });
    g = step(g, { type: 'answer', text: 'done' }, 0);
    expect(g.state.turn).toBe(1);
    for (let i = 1; i < GAMES.truth_or_dare.rounds; i += 1) {
      g = step(g, { type: 'choose', value: 'truth' }, g.state.turn);
      g = step(g, { type: 'answer', text: 'ok' }, g.state.turn);
    }
    expect(g.ended).toEqual({ reason: 'completed' });
    expect(cardTypes(g)).toContain('summary');
  });
  it('skipping a dare is free and moves on without any penalty card', () => {
    let g = start('truth_or_dare');
    g = step(g, { type: 'choose', value: 'dare' }, 0);
    g = step(g, { type: 'skip' }, 0);
    expect(g.skipped).toHaveLength(1);
    expect(g.state.turn).toBe(1);
    expect(JSON.stringify(g.cards)).not.toMatch(/lost|penalt|forfeit/i);
  });
  it('rejects an empty or oversized answer', () => {
    let g = start('truth_or_dare');
    g = step(g, { type: 'choose', value: 'truth' }, 0);
    expect(() => step(g, { type: 'answer', text: '   ' }, 0)).toThrow(GameError);
    expect(() => step(g, { type: 'answer', text: 'x'.repeat(500) }, 0)).toThrow(GameError);
  });
});

describe('pick games', () => {
  for (const game of ['would_you_rather', 'this_or_that', 'never_have_i_ever', 'guess_my_answer']) {
    it(`${game}: both answers are hidden until both are in, then revealed together`, () => {
      let g = start(game);
      expect(g.cards[0]).toMatchObject({ c: 'prompt' });
      g = step(g, { type: 'answer', value: 0 }, 0);
      expect(g.cards).toHaveLength(0);
      expect(JSON.stringify(g.state)).not.toContain('"picks"');
      expect(viewOf(g, 1).mine).toMatchObject({ pick: null });
      expect(() => step(g, { type: 'answer', value: 1 }, 0)).toThrow(GameError);
      g = step(g, { type: 'answer', value: 0 }, 1);
      expect(cardTypes(g)).toContain('reveal');
      expect(g.state.tally).toBe(1);
    });
  }
  it('runs all rounds to a summary and rejects an out-of-range pick', () => {
    let g = start('this_or_that');
    expect(() => step(g, { type: 'answer', value: 5 }, 0)).toThrow(GameError);
    for (let i = 0; i < GAMES.this_or_that.rounds; i += 1) {
      g = step(g, { type: 'answer', value: 0 }, 0);
      g = step(g, { type: 'answer', value: i % 2 }, 1);
    }
    expect(g.ended).toEqual({ reason: 'completed' });
    expect(cardTypes(g)).toContain('summary');
  });
  it('skipping serves another prompt and never penalises', () => {
    let g = start('would_you_rather');
    const first = g.state.prompt.id;
    g = step(g, { type: 'skip' }, 0);
    expect(g.skipped).toEqual([first]);
    expect(g.state.prompt.id).not.toBe(first);
  });
});

describe('compatibility quiz', () => {
  it('keeps answers private, then reveals the match count with per-question results', () => {
    let g = start('compat_quiz');
    const n = GAMES.compat_quiz.rounds;
    for (let i = 0; i < n; i += 1) g = step(g, { type: 'answer', value: 1 }, 0);
    expect(g.ended).toBeNull();
    expect(JSON.stringify(viewOf(g, 1))).not.toMatch(/"picks"/);
    expect(viewOf(g, 1).mine).toMatchObject({ answered: 0 });
    for (let i = 0; i < n; i += 1) g = step(g, { type: 'answer', value: i < 7 ? 1 : 2 }, 1);
    expect(g.ended).toEqual({ reason: 'completed' });
    expect(g.state.tally).toBe(7);
    expect(g.state.results).toHaveLength(n);
    expect(g.cards[0]).toMatchObject({ c: 'reveal', n: 7, of: n });
  });
  it('a skipped question never counts as a match', () => {
    let g = start('compat_quiz');
    const n = GAMES.compat_quiz.rounds;
    for (let i = 0; i < n; i += 1) g = step(g, { type: 'skip' }, 0);
    for (let i = 0; i < n; i += 1) g = step(g, { type: 'skip' }, 1);
    expect(g.state.tally).toBe(0);
  });
});

describe('two truths and a lie', () => {
  it('hides the lie from the guesser until the guess, then swaps', () => {
    let g = start('two_truths');
    expect(() => step(g, { type: 'set', texts: ['a', 'b', 'c'], value: 1 }, 1)).toThrow(GameError);
    g = step(g, { type: 'set', texts: ['I swim', 'I fly', 'I cook'], value: 1 }, 0);
    expect(cardTypes(g)).toEqual(['statements']);
    expect(JSON.stringify(g.cards)).not.toMatch(/"lie"/);
    expect(JSON.stringify(g.state)).not.toMatch(/"lie"/);
    expect(viewOf(g, 1).mine).toEqual({});
    expect(viewOf(g, 0).mine).toMatchObject({ lie: 1 });
    g = step(g, { type: 'answer', value: 1 }, 1);
    expect(g.cards[0]).toMatchObject({ c: 'reveal', lie: 1, ok: true });
    expect(g.state.tally).toBe(1);
    expect(g.state.turn).toBe(1);
  });
  it('needs exactly three statements and a lie index', () => {
    const g = start('two_truths');
    expect(() => step(g, { type: 'set', texts: ['a', 'b'], value: 0 }, 0)).toThrow(GameError);
    expect(() => step(g, { type: 'set', texts: ['a', 'b', 'c'], value: 3 }, 0)).toThrow(GameError);
  });
});

describe('emoji movie guess', () => {
  it('accepts only emoji clues, hides the answer, limits guesses and reveals', () => {
    let g = start('emoji_movie');
    expect(() => step(g, { type: 'set', clue: 'lion king', text: 'Lion King' }, 0)).toThrow(
      GameError,
    );
    expect(() => step(g, { type: 'set', clue: '🦁👑1', text: 'Lion King' }, 0)).toThrow(GameError);
    g = step(g, { type: 'set', clue: '🦁 👑', text: 'The Lion King' }, 0);
    expect(JSON.stringify(g.cards)).not.toContain('Lion King');
    expect(viewOf(g, 1).mine).toEqual({});
    g = step(g, { type: 'guess', text: 'Frozen' }, 1);
    g = step(g, { type: 'guess', text: 'Moana' }, 1);
    g = step(g, { type: 'guess', text: 'Shrek' }, 1);
    expect(cardTypes(g)).toContain('reveal');
    expect(g.cards.find((/** @type {any} */ c) => c.c === 'reveal')).toMatchObject({
      a: 'The Lion King',
      solved: false,
    });
  });
  it('a correct (near) guess solves it', () => {
    let g = start('emoji_movie');
    g = step(g, { type: 'set', clue: '🦁👑', text: 'The Lion King' }, 0);
    g = step(g, { type: 'guess', text: 'the lion kingg' }, 1);
    expect(g.state.tally).toBe(1);
  });
});

describe('20 questions', () => {
  it('the secret never leaves the thinker until the end, and the game stops at 20', () => {
    let g = start('twenty_questions');
    expect(g.state.turn).toBe(1);
    g = step(g, { type: 'set', text: 'Elephant' }, 1);
    expect(JSON.stringify(g.state)).not.toContain('Elephant');
    expect(JSON.stringify(g.cards)).not.toContain('Elephant');
    expect(viewOf(g, 0).mine).toEqual({});
    expect(viewOf(g, 1).mine).toMatchObject({ secret: 'Elephant' });
    for (let i = 0; i < GAMES.twenty_questions.rounds * 0 + 20; i += 1) {
      if (g.ended) break;
      g = step(g, { type: 'ask', text: `Is it thing ${i}?` }, 0);
      g = step(g, { type: 'answer', value: 1 }, 1);
    }
    expect(g.ended).toEqual({ reason: 'completed' });
    expect(g.state.asked).toBe(20);
    expect(g.cards.find((/** @type {any} */ c) => c.c === 'reveal')).toMatchObject({
      secret: 'Elephant',
      solved: false,
    });
  });
  it('a right guess ends it early and reveals', () => {
    let g = start('twenty_questions');
    g = step(g, { type: 'set', text: 'Elephant' }, 1);
    g = step(g, { type: 'guess', text: 'elephant' }, 0);
    expect(g.ended).toEqual({ reason: 'completed' });
    expect(g.state.solved).toBe(true);
  });
  it('only yes or no answers are accepted', () => {
    let g = start('twenty_questions');
    g = step(g, { type: 'set', text: 'Elephant' }, 1);
    g = step(g, { type: 'ask', text: 'Is it big?' }, 0);
    expect(() => step(g, { type: 'answer', value: 2 }, 1)).toThrow(GameError);
    expect(() => step(g, { type: 'answer', value: 'maybe' }, 1)).toThrow(GameError);
  });
});

describe('every game', () => {
  for (const game of GAME_IDS) {
    it(`${game}: end mid-game clears hidden state and posts an end card`, () => {
      let g = start(game);
      g = step(g, { type: 'end' }, 1);
      expect(g.ended).toEqual({ reason: 'ended' });
      expect(g.hidden).toEqual({});
      expect(g.cards.at(-1)).toEqual({ c: 'end', why: 'ended' });
      expect(() => step({ state: g.state, hidden: g.hidden }, { type: 'end' }, 0)).toThrow(
        GameError,
      );
    });
  }
  it('is deterministic for the same seed', () => {
    expect(start('would_you_rather').state.prompt).toEqual(start('would_you_rather').state.prompt);
  });
  it('a reconnecting player sees the same view as before', () => {
    const g = start('compat_quiz');
    expect(viewOf(g, 0)).toEqual(viewOf(JSON.parse(JSON.stringify(g)), 0));
  });
});
