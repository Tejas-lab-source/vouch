// @ts-check
/* eslint-disable security/detect-object-injection -- keys come from fixed category tables */
import { MODEL_CATEGORIES, ModerationFailure } from '../../domain/model-result.js';

/**
 * The fake Layer 2 provider for development, tests and CI (never allowed with Gossip on in
 * production; see the env guard). It reacts to markers in the text so tests can drive every
 * outcome without a network:
 *   [[fail:error]] [[fail:timeout]] [[fail:429]] [[fail:quota]] [[fail:malformed]]
 *   [[model:violence]] [[model:self-harm]] [[model:sexual/minors]] [[model:hate]]
 *   [[model:harassment]] [[model:sexual]] [[model:illicit]] [[model:borderline]]
 * Anything else is clean.
 * @returns {import('../../ports.js').TextModeration}
 */
export function createFakeModeration() {
  return {
    name: 'fake',
    /** @param {string} text */
    async classify(text) {
      const fail = /\[\[fail:(error|timeout|429|quota|malformed)\]\]/.exec(text)?.[1];
      if (fail) {
        const kind = fail === '429' ? 'rate_limited' : fail;
        throw new ModerationFailure(/** @type {any} */ (kind));
      }
      const model = /\[\[model:([a-z/-]+)\]\]/.exec(text)?.[1];
      /** @type {Record<string, boolean>} */
      const categories = {};
      /** @type {Record<string, number>} */
      const scores = {};
      for (const name of MODEL_CATEGORIES) {
        categories[name] = false;
        scores[name] = 0.001;
      }
      if (model === 'borderline') {
        scores['harassment'] = 0.3;
      } else if (model) {
        const name = model === 'illicit' ? 'illicit' : model;
        if (name in categories) {
          categories[name] = true;
          scores[name] = 0.95;
        }
      }
      return {
        flagged: Object.values(categories).some(Boolean),
        categories,
        scores,
      };
    },
  };
}
