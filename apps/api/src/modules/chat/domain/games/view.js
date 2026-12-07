// @ts-check
import { viewOf } from './engine.js';

/**
 * @typedef {import('../../adapters/pg/game-stores.js').GameRecord} GameRecord
 */

/**
 * One player's view of a game, in the shape of the `GameView` contract. Built from the
 * engine's `viewOf`: the other player's hidden half is never in it, and a finished game has no
 * hidden half at all.
 * @param {GameRecord} g @param {string} me
 */
export function gameView(g, me) {
  const slot = g.inviterId === me ? 0 : 1;
  const open = g.status === 'invited' || g.status === 'active';
  const base = {
    gameId: g.id,
    conversationId: g.conversationId,
    game: g.game,
    intensity: g.intensity,
    deck: g.deck,
    lang: g.lang,
    status: g.status,
    youAre: /** @type {0 | 1} */ (slot),
    expiresAt: g.status === 'invited' && g.expiresAt ? g.expiresAt.toISOString() : null,
    endedReason: /** @type {'completed' | 'ended' | 'closed' | 'expired' | null} */ (
      /** @type {any} */ (g.endedReason)
    ),
  };
  if (g.status !== 'active' && !(g.status === 'ended' && g.state.step)) {
    return {
      ...base,
      step: null,
      round: 0,
      rounds: 0,
      awaiting: /** @type {'you' | 'them' | 'none'} */ (
        g.status === 'invited' ? (slot === 1 ? 'you' : 'them') : 'none'
      ),
      tally: 0,
      prompt: null,
      clue: null,
      asked: 0,
      guesses: 0,
      target: null,
      statements: null,
      mine: {},
      reveals: [],
      results: null,
      done: !open,
    };
  }
  const v = viewOf({ state: g.state, hidden: g.hidden }, slot);
  return {
    ...base,
    step: v.step ?? null,
    round: v.round ?? 0,
    rounds: v.rounds ?? 0,
    awaiting: /** @type {'you' | 'them' | 'both' | 'none'} */ (open ? v.awaiting : 'none'),
    tally: v.tally,
    prompt: v.prompt,
    clue: v.clue,
    asked: v.asked,
    guesses: v.guesses,
    target: v.target,
    statements: v.statements,
    ...('questions' in v ? { questions: v.questions, progress: v.progress } : {}),
    mine: v.mine,
    reveals: v.reveals,
    results: v.results,
    done: v.done || !open,
  };
}
