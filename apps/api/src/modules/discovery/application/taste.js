// @ts-check
import { TOTAL, featuresOf, relevanceOf, summarise, tasteInWords } from '../domain/taste.js';

/** Students copied from Redis to Postgres per step of the snapshot job. */
const SNAPSHOT_BATCH = 200;

/**
 * Learning from swipes (Phase 17, Stage 2, ADR 0060): the counters the discovery consumers
 * keep, the snapshot job, the student's two controls, the data the learning scorers read, and
 * the plain-words export. Counters are statistics: a failure here is logged and counted, never
 * allowed to fail the event that carries the interaction log.
 * @param {import('../ports.js').DiscoveryDeps & import('../ports.js').TrackingDeps & { taste: import('../ports.js').TasteStore, label: (feature: string) => string | null, learning: { minSwipes: number, snapshotMinutes: number } }} deps
 */
export function makeTaste(deps) {
  const { useCase, uow, source, taste, builds, flags, metrics, clock, logger, read, label } = deps;

  /** The kill switch for the learning scorers: `recs.learning` (default OFF, % rollout). @param {string} userId */
  const learningOn = (userId) => flags.isEnabledOr('recs.learning', { userId }, false);

  /** `recs.tracking` off stops the interaction log, and learning with it. */
  const trackingOn = () =>
    flags.isEnabledOr('recs.tracking', {}, deps.tracking.enabledByDefault).catch(() => false);

  /**
   * Reloads one student's counters from Postgres into Redis (after a loss or an expiry).
   * @param {string} userId
   */
  async function reload(userId) {
    const rows = await read((stores) => stores.taste.counts(userId));
    await taste.restore(userId, rows);
    metrics.count('vouch_taste_reloads_total', 'Taste counters reloaded from Postgres.', {}, 1);
  }

  /**
   * One command to Redis; if Redis has no counters the student's are reloaded first.
   * @param {string} userId @param {'s' | 'l' | 'p'} kind @param {Map<string, number>} pairs
   */
  async function apply(userId, kind, pairs) {
    const list = [...pairs];
    let result = await taste.update(userId, kind, list);
    if (result === 'missing') {
      await reload(userId);
      result = await taste.update(userId, kind, list);
    }
    return result;
  }

  /**
   * Adds the `_` total to a feature count map.
   * @param {Map<string, number>} pairs @param {number} total
   */
  const withTotal = (pairs, total) => pairs.set(TOTAL, (pairs.get(TOTAL) ?? 0) + total);

  /** @param {string | Date} eventTime */
  const recordLag = (eventTime) =>
    metrics.setGauge(
      'vouch_taste_lag_seconds',
      'Seconds between the newest taste event and its counters being updated.',
      {},
      Math.max(0, (clock.now().getTime() - new Date(eventTime).getTime()) / 1000),
    );

  /** @param {() => Promise<void>} fn */
  async function guarded(fn) {
    try {
      if (await trackingOn()) await fn();
    } catch (err) {
      logger.warn({ err }, 'taste update failed');
      metrics.count('vouch_taste_errors_total', 'Taste counter updates that failed.', {}, 1);
    }
  }

  const consumers = {
    /** `deck.served.v1`: every card shown counts once for each of its features. @param {any} p */
    onDeckServed: (p) =>
      guarded(async () => {
        const found = await source.featuresOf(p.targetIds);
        /** @type {Map<string, number>} */
        const pairs = new Map();
        let shown = 0;
        for (const id of p.targetIds) {
          const card = found.get(id);
          if (!card) continue;
          shown += 1;
          for (const f of featuresOf(card)) pairs.set(f, (pairs.get(f) ?? 0) + 1);
        }
        if (shown === 0) return;
        await apply(p.viewerId, 's', withTotal(pairs, shown));
        recordLag(p.servedAt);
      }),

    /** `swipe.recorded.v1`: a like counts for the card's features, a pass only as a swipe. @param {any} p */
    onSwipeRecorded: (p) =>
      guarded(async () => {
        if (p.source === 'radar') return;
        const card = (await source.featuresOf([p.targetId])).get(p.targetId);
        /** @type {Map<string, number>} */
        const pairs = new Map();
        if (card && p.direction === 'like') {
          for (const f of featuresOf(card)) pairs.set(f, 1);
          withTotal(pairs, 1);
        }
        await apply(p.swiperId, p.direction === 'like' ? 'l' : 'p', pairs);
        recordLag(p.swipedAt);
      }),

    /** `user.deleted.v1`: counters, summary and setting go with the account. @param {any} p @param {{ stores: ReturnType<typeof import('../adapters/pg/stores.js').createDiscoveryStores> }} scope */
    onUserDeleted: async (p, { stores }) => {
      await stores.taste.remove(p.userId);
      await stores.taste.removeSettings(p.userId);
      // Phase 17, Stage 3 (ADR 0061): the student's collaborative-filtering vectors go too.
      await stores.cf.removeVectors(p.userId);
      // Phase 17, Stage 4 (ADR 0062): experiment assignments and reporter marks.
      await stores.experiments.removeForUser(p.userId);
      await taste.clear(p.userId);
      await taste.setOff(p.userId, false);
    },
  };

  /**
   * The snapshot job (every few minutes): changed counters to Postgres, the compact summary to
   * Postgres and Redis. Also rebuilds the "learning off" set from Postgres, so a Redis loss
   * cannot turn learning back on for someone who turned it off.
   */
  async function snapshot() {
    const off = await uow.run(({ stores }) => stores.taste.offUsers());
    await taste.replaceOff(off);
    let students = 0;
    let rows = 0;
    for (;;) {
      const batch = await taste.takeDirty(SNAPSHOT_BATCH);
      if (batch.length === 0) break;
      for (const userId of batch) {
        try {
          const counters = await taste.counters(userId);
          if (!counters) continue;
          const summary = summarise(counters);
          const changed = [...counters].map(([feature, c]) => ({ feature, ...c }));
          rows += await uow.run(async ({ stores }) => {
            const n = await stores.taste.upsertCounts(userId, changed);
            await stores.taste.putSummary(userId, summary);
            return n;
          });
          await taste.putSummary(userId, summary);
          students += 1;
        } catch (err) {
          // Put the student back: the next run tries again.
          await taste.markDirty([userId]).catch(() => {});
          logger.warn({ err, userId }, 'taste snapshot failed for one student');
        }
      }
      if (batch.length < SNAPSHOT_BATCH) break;
    }
    // Redis memory (`vouch_redis_memory_ratio`, alert at 70%) is also reported by the platform
    // metrics; this one is the whole instance's use, with the taste share estimated by the load test.
    const memory = await taste.memory().catch(() => null);
    if (memory) {
      metrics.setGauge(
        'vouch_taste_redis_used_bytes',
        'Redis memory in use (taste counters live here).',
        {},
        memory.used,
      );
    }
    metrics.setGauge(
      'vouch_taste_snapshot_students',
      'Students copied to Postgres by the last snapshot.',
      {},
      students,
    );
    logger.info({ students, rows }, 'taste snapshot');
    return { students, rows };
  }

  /**
   * Builds share one worker, so what the scorers read is kept by student, not by build: the
   * students being built for (`active`) and the summaries loaded for them and their candidates.
   * @type {{ active: Set<string>, summaries: Map<string, import('../domain/taste.js').Summary | null> }}
   */
  const shared = { active: new Set(), summaries: new Map() };

  /**
   * Loads what the learning scorers need for one build. Nothing is loaded (the scorers say
   * "does not apply") unless learning is on for the viewer, the viewer has not turned it off,
   * and Redis answered. A candidate who turned personalisation off is never used. Call
   * `release` when the build is done.
   * @param {import('../ports.js').Viewer} viewer
   * @param {readonly import('../ports.js').Candidate[]} candidates
   */
  async function forBuild(viewer, candidates) {
    try {
      if (!(await learningOn(viewer.userId)) || !(await trackingOn())) return false;
      const ids = [viewer.userId, ...candidates.map((c) => c.userId)];
      const off = await taste.offAmong(ids);
      if (off.has(viewer.userId)) return false;
      const found = await summariesOf(ids.filter((id) => !off.has(id)));
      if (shared.summaries.size > 20_000) shared.summaries.clear();
      for (const id of ids) shared.summaries.set(id, off.has(id) ? null : (found.get(id) ?? null));
      shared.active.add(viewer.userId);
      return true;
    } catch (err) {
      // Fail open: the deck is built from profiles alone.
      logger.warn({ err, viewerId: viewer.userId }, 'learning unavailable; using profile scores');
      return false;
    }
  }

  /** @param {string} viewerId */
  const release = (viewerId) => void shared.active.delete(viewerId);

  /**
   * Summaries from Redis; the ones it lacks are read from Postgres and put back.
   * @param {readonly string[]} ids
   */
  async function summariesOf(ids) {
    const found = await taste.summaries(ids);
    const missing = ids.filter((id) => !found.get(id));
    if (missing.length > 0) {
      const rows = await read((stores) => stores.taste.summaries(missing));
      for (const row of rows) {
        const summary = { n: row.swipes, o: row.overall, w: row.weights };
        found.set(row.userId, summary);
        await taste.putSummary(row.userId, summary).catch(() => {});
      }
    }
    return found;
  }

  /**
   * The relevance of one candidate for the viewer (null: does not apply).
   * @param {import('../ports.js').Candidate} viewer @param {import('../ports.js').Candidate} candidate
   */
  const relevance = (viewer, candidate) =>
    shared.active.has(viewer.userId)
      ? relevanceOf({
          viewer: shared.summaries.get(viewer.userId) ?? null,
          candidate: shared.summaries.get(candidate.userId) ?? null,
          viewerFeatures: featuresOf(viewer),
          candidateFeatures: featuresOf(candidate),
          minSwipes: deps.learning.minSwipes,
        })
      : null;

  // --- the student's controls (Settings → Privacy) --------------------------------------------

  const getPersonalisation = useCase('discovery.getPersonalisation', async (_input, ctx) => ({
    personalise: await read((stores) =>
      stores.taste.personalised(/** @type {string} */ (ctx.actor?.userId)),
    ),
  }));

  const putPersonalisation = useCase(
    'discovery.putPersonalisation',
    /** @param {{ personalise: boolean }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await uow.run(({ stores }) => stores.taste.setPersonalised(userId, input.personalise));
      // Off stops learning at once; on starts again. A failed Redis write is repaired by the
      // snapshot job, which rebuilds the set from Postgres.
      await taste.setOff(userId, !input.personalise).catch((err) => {
        logger.warn({ err, userId }, 'could not update the learning-off set');
      });
      await builds.enqueueBuild(userId, 'eligibility_changed').catch(() => {});
      return { personalise: input.personalise };
    },
    { idempotent: true },
  );

  const resetRecommendations = useCase(
    'discovery.resetRecommendations',
    async (_input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await uow.run(({ stores }) => stores.taste.remove(userId));
      await taste.clear(userId).catch((err) => {
        logger.warn({ err, userId }, 'could not clear taste counters in Redis');
      });
      await builds.enqueueBuild(userId, 'eligibility_changed').catch(() => {});
      return { reset: /** @type {const} */ (true) };
    },
    { idempotent: true },
  );

  /**
   * The taste summary in plain words, for the student's own data export (never numbers, never
   * anyone else).
   * @param {string} userId
   */
  async function exportFor(userId) {
    const [personalise, rows] = await Promise.all([
      read((stores) => stores.taste.personalised(userId)),
      read((stores) => stores.taste.summaries([userId])),
    ]);
    const row = rows.at(0);
    const words = tasteInWords(
      row ? { n: row.swipes, o: row.overall, w: row.weights } : null,
      label,
    );
    return {
      personaliseMyDeck: personalise,
      ...words,
      note:
        'Vouch learns from the cards you like and pass, to order your deck. This is what it has ' +
        'learned: features of profiles you like more or less than usual. You can switch this ' +
        'off, or reset it, in Settings → Privacy.',
    };
  }

  return {
    consumers,
    snapshot,
    forBuild,
    release,
    relevance,
    getPersonalisation,
    putPersonalisation,
    resetRecommendations,
    exportFor,
  };
}
