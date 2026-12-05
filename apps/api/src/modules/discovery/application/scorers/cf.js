// @ts-check

/** @typedef {import('../../../../platform/pipelines.js').PipelineStep} Step */

/**
 * "People like you also liked" (Phase 17, Stage 3, ADR 0061): the reciprocal dot product of the
 * two students' vectors. `applies` is false unless `recs.cf` is on, a usable model exists and
 * both have vectors; the score then adds nothing.
 * @param {{ score: (viewer: any, candidate: any) => number | null }} deps
 * @returns {Step}
 */
export const cf = ({ score }) => ({
  id: 'discovery.cf',
  order: 51,
  run: ({ viewer, candidate }) => {
    const found = score(viewer, candidate);
    return found === null
      ? { score: 0, applies: false, reason: 'n/a' }
      : { score: found, applies: true, reason: 'similar students' };
  },
});
