// @ts-check
/* eslint-disable security/detect-object-injection -- keys come from fixed category tables */
import { CATEGORY_PRIORITY } from './blocklist.js';

/**
 * Layer 2 of Gossip moderation (ADR 0073): reading what the text-moderation provider returned.
 * Anything that is not exactly the documented shape is `malformed`, and the caller holds the
 * post. Scores and thresholds never leave this module's callers: they are not stored on the
 * post, not logged and not returned to anyone.
 *
 * @typedef {{ flagged: boolean, categories: Record<string, boolean>, scores: Record<string, number> }} ModelResult
 * @typedef {{ blockScore: number, holdScore: number, thresholds: Record<string, number> }} ModelThresholds
 */

/** The categories the OpenAI moderation model reports (omni-moderation). All must be present. */
export const MODEL_CATEGORIES = Object.freeze([
  'harassment',
  'harassment/threatening',
  'hate',
  'hate/threatening',
  'illicit',
  'illicit/violent',
  'self-harm',
  'self-harm/intent',
  'self-harm/instructions',
  'sexual',
  'sexual/minors',
  'violence',
  'violence/graphic',
]);

/** Our category for each model category. */
const MAP = /** @type {Record<string, import('./blocklist.js').BlockCategory>} */ ({
  harassment: 'harassment',
  'harassment/threatening': 'threat',
  hate: 'hate',
  'hate/threatening': 'threat',
  illicit: 'drugs',
  'illicit/violent': 'threat',
  'self-harm': 'self_harm',
  'self-harm/intent': 'self_harm',
  'self-harm/instructions': 'self_harm',
  sexual: 'sexual',
  'sexual/minors': 'sexual_violence',
  violence: 'threat',
  'violence/graphic': 'threat',
});

export class ModerationFailure extends Error {
  /** @param {'malformed' | 'error' | 'timeout' | 'rate_limited' | 'quota'} kind */
  constructor(kind) {
    super(`text moderation ${kind}`);
    this.name = 'ModerationFailure';
    this.kind = kind;
  }
}

/**
 * Validates the OpenAI `/v1/moderations` response for one input.
 * @param {unknown} json @returns {ModelResult}
 */
export function parseOpenAiResponse(json) {
  const root = /** @type {any} */ (json);
  const result = Array.isArray(root?.results) && root.results.length === 1 ? root.results[0] : null;
  if (!result || typeof result.flagged !== 'boolean') throw new ModerationFailure('malformed');
  const { categories, category_scores: scores } = result;
  if (typeof categories !== 'object' || categories === null)
    throw new ModerationFailure('malformed');
  if (typeof scores !== 'object' || scores === null) throw new ModerationFailure('malformed');
  /** @type {Record<string, boolean>} */
  const flags = {};
  /** @type {Record<string, number>} */
  const values = {};
  for (const name of MODEL_CATEGORIES) {
    const flag = categories[name];
    const score = scores[name];
    // `null` flags exist for categories a model does not cover; every other value is checked.
    if (typeof flag !== 'boolean') throw new ModerationFailure('malformed');
    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 1)
      throw new ModerationFailure('malformed');
    flags[name] = flag;
    values[name] = score;
  }
  return { flagged: result.flagged, categories: flags, scores: values };
}

/**
 * What to do with a post given the model's answer: publish, hold, or block. Fail closed: only
 * a clean answer passes.
 * @param {ModelResult} result @param {ModelThresholds} settings
 * @returns {{ outcome: 'pass' | 'hold' | 'block', category: import('./blocklist.js').BlockCategory | 'held' | null, urgent: boolean }}
 */
export function decideFromModel(result, settings) {
  /** @type {Map<string, { block: boolean, hold: boolean }>} */
  const byCategory = new Map();
  for (const name of MODEL_CATEGORIES) {
    const category = /** @type {string} */ (MAP[name]);
    const score = /** @type {number} */ (result.scores[name]);
    const flagged = result.categories[name] === true;
    const limit = settings.thresholds[name] ?? settings.blockScore;
    // Drugs-type content is only ever held, never blocked outright.
    const blocks = category !== 'drugs' && (flagged || score >= limit);
    const holds = blocks ? false : flagged || score >= settings.holdScore;
    const current = byCategory.get(category) ?? { block: false, hold: false };
    byCategory.set(category, {
      block: current.block || blocks,
      hold: current.hold || holds,
    });
  }
  for (const category of CATEGORY_PRIORITY) {
    if (byCategory.get(category)?.block) {
      const urgent =
        category === 'threat' ||
        (category === 'sexual_violence' &&
          (result.categories['sexual/minors'] === true ||
            (result.scores['sexual/minors'] ?? 0) >= settings.blockScore));
      return { outcome: 'block', category, urgent };
    }
  }
  for (const category of CATEGORY_PRIORITY) {
    if (byCategory.get(category)?.hold) return { outcome: 'hold', category, urgent: false };
  }
  // The provider flagged the text without naming a category we know: a person decides.
  if (result.flagged) return { outcome: 'hold', category: 'held', urgent: false };
  return { outcome: 'pass', category: null, urgent: false };
}
