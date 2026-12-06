// @ts-check

/** @typedef {import('../../../../platform/pipelines.js').PipelineStep} Step */

/**
 * Learned relevance (Phase 17, Stage 2, ADR 0060): sqrt(P(viewer likes) × P(candidate likes
 * back)). `applies` is false unless learning is on for the viewer and both have enough swipes;
 * the ranker then keeps the profile scores (R3) for that candidate. The probabilities are
 * never put in a reason or a response.
 * @param {{ relevance: (viewer: any, candidate: any) => { relevance: number } | null }} deps
 * @returns {Step}
 */
export const relevance = ({ relevance: compute }) => ({
  id: 'discovery.relevance',
  order: 50,
  run: ({ viewer, candidate }) => {
    const found = compute(viewer, candidate);
    return found
      ? { score: found.relevance, applies: true, reason: 'learned' }
      : { score: 0, applies: false, reason: 'n/a' };
  },
});
