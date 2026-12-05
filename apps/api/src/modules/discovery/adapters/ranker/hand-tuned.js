// @ts-check
import { DECK } from '../../domain/deck.js';
import { rank } from '../../domain/ranking.js';

/** The scorers that existed before Phase 17: all that `recs.ranking.v1` off uses. */
export const LEGACY_SCORERS = Object.freeze([
  'discovery.recency',
  'discovery.completeness',
  'discovery.newUser',
  'discovery.exposureCap',
]);

/** Longest run of cards with the same top interest (Phase 17, ADR 0059). */
const MAX_RUN = 3;
/** An exploration candidate must reach this share of the deck's median total. */
const GOOD_ENOUGH = 0.5;

/**
 * `HandTunedRanker`: combines scorer outputs with weights from config (ADR 0014), gates out
 * capped candidates, and diversifies the first 10 slots. Phase 17 adds the profile scorers, the
 * congestion gate, the variety rule and the exploration slots; with `v1: false` (the
 * `recs.ranking.v1` kill switch) it ranks exactly as before. A learned ranker can replace it
 * behind the same `Ranker` port.
 * @param {import('../../ports.js').RankingSettings} settings
 * @returns {import('../../ports.js').Ranker}
 */
export function createHandTunedRanker(settings) {
  const base = configsOf(settings);
  return {
    rank: (scored, options = {}) => {
      // Phase 17, Stage 4 (ADR 0062): an experiment variant overrides weights and exploration only.
      const { legacy, v1, every } = options.overrides
        ? configsOf({ ...settings, ...options.overrides })
        : base;
      if (options.v1 === false) {
        const only = scored.map((s) => ({
          ...s,
          scores: new Map([...s.scores].filter(([id]) => LEGACY_SCORERS.includes(id))),
        }));
        return rank(only, legacy);
      }
      return rank(scored, {
        ...v1,
        exploration: every > 0 ? { every, seed: options.seed ?? 1, goodEnough: GOOD_ENOUGH } : null,
      });
    },
  };
}

/** @param {import('../../ports.js').RankingSettings} settings */
function configsOf(settings) {
  const common = {
    base: settings.weightBase,
    newUserScorer: 'discovery.newUser',
    maxNewUsersTop: settings.maxNewUsersTop10,
    diversifySlots: DECK.diversifySlots,
    size: DECK.size,
  };
  const legacy = {
    ...common,
    weights: new Map([
      ['discovery.recency', settings.weightRecency],
      ['discovery.completeness', settings.weightCompleteness],
      ['discovery.newUser', settings.weightNewUser],
    ]),
    gates: ['discovery.exposureCap'],
  };
  const v1 = {
    ...common,
    weights: new Map([
      ...legacy.weights,
      ['discovery.intent', settings.weightIntent ?? 0],
      ['discovery.interests', settings.weightInterests ?? 0],
      ['discovery.lifestyle', settings.weightLifestyle ?? 0],
      ['discovery.language', settings.weightLanguage ?? 0],
      ['discovery.style', settings.weightStyle ?? 0],
      ['discovery.relevance', settings.weightRelevance ?? 0],
      ['discovery.cf', settings.weightCf ?? 0],
    ]),
    // Learned relevance takes the place of the profile scorers when it applies (ADR 0060).
    replaces: {
      id: 'discovery.relevance',
      ids: [
        'discovery.intent',
        'discovery.interests',
        'discovery.lifestyle',
        'discovery.language',
        'discovery.style',
      ],
    },
    gates: ['discovery.exposureCap', 'discovery.congestion'],
    maxRun: MAX_RUN,
  };
  const every =
    settings.explorationRate && settings.explorationRate > 0
      ? Math.max(2, Math.round(1 / settings.explorationRate))
      : 0;
  return { legacy, v1, every };
}
