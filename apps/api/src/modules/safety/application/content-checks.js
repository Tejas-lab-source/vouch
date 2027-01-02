// @ts-check
import { judgeModeration } from '../domain/moderation.js';

/** The chain safety owns (fail closed: no verdict means no approval). */
export const CONTENT_CHECKS = 'safety.contentChecks';

/** Providers that cost money per photo; only these count against the daily cap. */
const PAID_PROVIDERS = new Set(['rekognition']);
/** The reason a photo waits for a person because the day's automatic checks ran out. */
export const CAP_REASON = 'daily automatic check limit reached';

/**
 * The image-moderation step of `safety.contentChecks`: asks the moderation provider about the
 * processed image and turns its findings into a verdict.
 *
 * Phase 33 (Stage 2): a paid provider is called at most `photoCheckDailyCap` times per UTC day,
 * service-wide (an atomic Redis counter). Above the cap, or when the counter cannot be read, the
 * photo is NOT sent to AWS and goes to a person (`review`), never to approval or rejection. The
 * verdict also carries `faces`, the number of faces found when the provider counted them.
 * @param {Pick<import('../ports.js').SafetyDeps, 'moderation' | 'thresholds'> & { redis?: any, clock?: { now: () => Date }, photoCheckDailyCap?: number, logger?: any }} deps
 * @returns {import('../../../platform/pipelines.js').PipelineStep}
 */
export function imageModerationStep({
  moderation,
  thresholds,
  redis,
  clock,
  photoCheckDailyCap,
  logger,
}) {
  /** True when this check fits in today's budget. Fails towards a person, never towards AWS. */
  async function withinBudget() {
    if (!PAID_PROVIDERS.has(moderation.name) || !redis || !photoCheckDailyCap) return true;
    const day = (clock?.now() ?? new Date()).toISOString().slice(0, 10);
    const key = `safety:photo-check:cap:${day}`;
    try {
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, 2 * 24 * 3600);
      if (count <= photoCheckDailyCap) return true;
      await redis.decr(key).catch(() => {});
      logger?.warn({ cap: photoCheckDailyCap }, 'photo check daily cap reached; sending to review');
      return false;
    } catch (err) {
      logger?.error({ err }, 'photo check cap unavailable; sending to review');
      return false;
    }
  }

  return {
    id: 'safety.imageModeration',
    order: 10,
    run: async (/** @type {{ kind: string, image?: Uint8Array }} */ input) => {
      if (input.kind !== 'photo' || !input.image) {
        throw new Error('image moderation needs the photo bytes');
      }
      if (!(await withinBudget())) {
        return { verdict: 'review', reasons: [CAP_REASON], provider: 'cap', faces: null };
      }
      const findings = await moderation.inspect(input.image);
      const verdict = judgeModeration(findings, thresholds);
      return { ...verdict, provider: moderation.name, faces: findings.faceCount ?? null };
    },
  };
}
