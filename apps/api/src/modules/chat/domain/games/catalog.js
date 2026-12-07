// @ts-check
/* eslint-disable security/detect-object-injection -- lookups use the fixed game table */

/** The nine games (ADR 0095). `prompts` lists the deck kinds a game draws; none means no deck. */
export const GAMES = Object.freeze({
  truth_or_dare: { prompts: ['truth', 'dare'], campus: true, rounds: 8 },
  would_you_rather: { prompts: ['pair'], campus: true, rounds: 5 },
  this_or_that: { prompts: ['pair'], campus: true, rounds: 10 },
  two_truths: { prompts: [], campus: false, rounds: 2 },
  compat_quiz: { prompts: ['quiz'], campus: true, rounds: 10 },
  never_have_i_ever: { prompts: ['statement'], campus: true, rounds: 8 },
  emoji_movie: { prompts: [], campus: false, rounds: 2 },
  twenty_questions: { prompts: [], campus: false, rounds: 1 },
  guess_my_answer: { prompts: ['quiz'], campus: true, rounds: 6 },
});

export const GAME_IDS = /** @type {readonly (keyof typeof GAMES)[]} */ (Object.keys(GAMES));
export const INTENSITIES = /** @type {const} */ (['chill', 'flirty']);
export const DECKS = /** @type {const} */ (['general', 'campus']);
export const LANGS = /** @type {const} */ (['en', 'hi', 'hinglish']);

/** Hard limits shared by the engine and the contracts (a test keeps them equal). */
export const GAME_LIMITS = Object.freeze({
  answerMax: 200,
  statementMax: 120,
  secretMax: 40,
  questionMax: 120,
  guessMax: 60,
  clueMaxEmoji: 12,
  maxQuestions: 20,
  maxGuessesEmoji: 3,
  maxSkipsPerRound: 3,
});

/** @param {string} game */
export const usesPrompts = (game) =>
  (GAMES[/** @type {keyof typeof GAMES} */ (game)]?.prompts.length ?? 0) > 0;
