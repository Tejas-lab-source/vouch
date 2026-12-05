// @ts-check
import { cfScore, modelUsable } from '../domain/cf.js';

/** How long the "which model is current" answer is kept (one query a minute at most). */
const MODEL_CACHE_MS = 60_000;

/**
 * "People like you also liked" at serving time (Phase 17, Stage 3, ADR 0061): which model is
 * usable, the vectors of the people in one build, and the score. Nothing here trains anything:
 * the trainer is a separate nightly job. Every failure turns the scorer off for that build.
 * @param {import('../ports.js').DiscoveryDeps & import('../ports.js').TrackingDeps & { taste: import('../ports.js').TasteStore, cf: { minUsers: number, minSwipes: number, minLift: number, maxAgeDays: number } }} deps
 */
export function makeCf(deps) {
  const { flags, read, clock, logger, metrics, cf: gates, taste } = deps;

  /** @type {{ at: number, model: { version: number } | null }} */
  let cached = { at: 0, model: null };

  /** The current usable model, or null (cf is off). */
  async function currentModel() {
    const now = clock.now();
    if (now.getTime() - cached.at < MODEL_CACHE_MS) return cached.model;
    const record = await read((stores) => stores.cf.latestUsable());
    const verdict = modelUsable(record, { ...gates, now });
    const model = verdict.ok && record ? { version: record.version } : null;
    cached = { at: now.getTime(), model };
    metrics.setGauge(
      'vouch_cf_model_usable',
      '1 when collaborative filtering has a usable model (Phase 17, R5).',
      {},
      model ? 1 : 0,
    );
    if (record) {
      const lift = Number(record.metrics?.lift);
      if (Number.isFinite(lift))
        metrics.setGauge(
          'vouch_cf_model_lift',
          'NDCG@10 lift of the newest model over R4 (offline).',
          {},
          lift,
        );
      metrics.setGauge(
        'vouch_cf_model_students',
        'Students in the newest model.',
        {},
        record.users,
      );
      metrics.setGauge(
        'vouch_cf_model_age_seconds',
        'Age of the newest approved collaborative-filtering model.',
        {},
        Math.max(0, (now.getTime() - new Date(record.trainedAt).getTime()) / 1000),
      );
    }
    if (!model && record)
      logger.warn({ reason: verdict.ok ? '' : verdict.reason }, 'cf model not used');
    return model;
  }

  /**
   * Builds share one worker, so vectors are kept by student, and the students being built for
   * are listed (the same arrangement as the taste summaries).
   * @type {{ active: Set<string>, vectors: Map<string, { vector: number[], appeal: number[] } | null> }}
   */
  const shared = { active: new Set(), vectors: new Map() };

  /**
   * Loads the vectors for one build. Nothing is loaded (the scorer says "does not apply") unless
   * `recs.cf` is on for the viewer, a usable model exists, the viewer has not turned
   * personalisation off, and everything answered.
   * @param {import('../ports.js').Viewer} viewer
   * @param {readonly import('../ports.js').Candidate[]} candidates
   */
  async function forBuild(viewer, candidates) {
    try {
      if (!(await flags.isEnabledOr('recs.cf', { userId: viewer.userId }, false))) return false;
      const model = await currentModel();
      if (!model) return false;
      const ids = [viewer.userId, ...candidates.map((c) => c.userId)];
      const off = await taste.offAmong(ids);
      if (off.has(viewer.userId)) return false;
      const rows = await read((stores) =>
        stores.cf.vectors(
          model.version,
          ids.filter((id) => !off.has(id)),
        ),
      );
      if (shared.vectors.size > 20_000) shared.vectors.clear();
      for (const id of ids) shared.vectors.set(id, null);
      for (const row of rows) shared.vectors.set(row.userId, row);
      if (shared.vectors.get(viewer.userId) === null) return false;
      shared.active.add(viewer.userId);
      return true;
    } catch (err) {
      logger.warn({ err, viewerId: viewer.userId }, 'cf unavailable; skipping it');
      return false;
    }
  }

  /** @param {string} viewerId */
  const release = (viewerId) => void shared.active.delete(viewerId);

  /**
   * The reciprocal score for one pair, or null when it does not apply.
   * @param {{ userId: string }} viewer @param {{ userId: string }} candidate
   */
  const score = (viewer, candidate) =>
    shared.active.has(viewer.userId)
      ? cfScore(shared.vectors.get(viewer.userId), shared.vectors.get(candidate.userId))
      : null;

  /** @param {string} userId */
  const exportFor = async (userId) => ({
    modelProfileStored: await read((stores) => stores.cf.hasVectors(userId)),
  });

  return { forBuild, release, score, exportFor, currentModel };
}
