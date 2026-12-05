// @ts-check
import {
  congestionScore,
  intentScore,
  interestScore,
  languageScore,
  lifestyleFit,
  sharedItems,
  styleFit,
} from '../../domain/profile-scores.js';

/** @typedef {import('../../../../platform/pipelines.js').PipelineStep} Step */

/** Intent match: what each person is looking for (ADR 0059). @returns {Step} */
export const intent = () => ({
  id: 'discovery.intent',
  order: 40,
  run: ({ viewer, candidate }) => ({
    score: intentScore(viewer.lookingFor, candidate.lookingFor),
    reason: `${viewer.lookingFor ?? '?'} / ${candidate.lookingFor ?? '?'}`,
  }),
});

/** Shared interests, as a Jaccard index. @returns {Step} */
export const interests = () => ({
  id: 'discovery.interests',
  order: 41,
  run: ({ viewer, candidate }) => ({
    score: interestScore(viewer.interests, candidate.interests),
    reason: `${sharedItems(viewer.interests, candidate.interests).length} shared`,
  }),
});

/** Lifestyle fit: the share of matching answers both gave. @returns {Step} */
export const lifestyle = () => ({
  id: 'discovery.lifestyle',
  order: 42,
  run: ({ viewer, candidate }) => {
    const fit = lifestyleFit(viewer, candidate);
    return { score: fit.score, reason: `${fit.fields.length}/${fit.answered} match` };
  },
});

/** A shared language, lightly. @returns {Step} */
export const language = () => ({
  id: 'discovery.language',
  order: 43,
  run: ({ viewer, candidate }) => ({
    score: languageScore(viewer.languages, candidate.languages),
    reason: 'shared language',
  }),
});

/**
 * Relationship-style fit, only from styles published to matching (never a hidden one).
 * @returns {Step}
 */
export const relationshipStyle = () => ({
  id: 'discovery.style',
  order: 44,
  run: ({ viewer, candidate }) => ({
    score: styleFit(viewer.relationshipStyle, candidate.relationshipStyle),
    reason: 'style fit',
  }),
});

/**
 * Congestion control: someone with a long queue of unanswered likes is shown less, from counts
 * alone (no one's identity). The ranker treats it as a gate that never reaches zero.
 * @param {{ threshold: number, counts: () => Map<string, number> }} deps
 * @returns {Step}
 */
export const congestion = ({ threshold, counts }) => ({
  id: 'discovery.congestion',
  order: 60,
  run: ({ candidate }) => {
    const pending = counts().get(candidate.userId) ?? 0;
    return { score: congestionScore(pending, threshold), reason: `${pending} pending` };
  },
});
