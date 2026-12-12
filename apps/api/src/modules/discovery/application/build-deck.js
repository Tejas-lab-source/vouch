// @ts-check
import { DECK } from '../domain/deck.js';
import { dayKey } from '../domain/scores.js';
import { encodeReasons, reasonsFor } from '../domain/reasons.js';

export const CANDIDATE_FILTERS = 'discovery.candidateFilters';
export const SCORERS = 'discovery.scorers';

/**
 * The deck worker (job `discovery.buildDeck`): candidates → filters → scorers → ranker → the
 * top 50 ids in Redis. Never runs on the request path.
 * @param {import('../ports.js').DiscoveryDeps & Partial<import('../ports.js').TrackingDeps> & { exposure: { prefetch: (ids: readonly string[], day: string) => Promise<void> }, backlog?: { prefetch: (ids: readonly string[]) => Promise<void> }, tasteApi?: { forBuild: (viewer: any, candidates: any[]) => Promise<boolean>, release: (viewerId: string) => void }, cfApi?: { forBuild: (viewer: any, candidates: any[]) => Promise<boolean>, release: (viewerId: string) => void }, experimentsApi?: { variantFor: (userId: string) => Promise<{ variant: string, config: { learning?: boolean, cf?: boolean }, overrides: Record<string, number> } | null> }, metrics?: any }} deps
 */
export function makeBuildDeck({
  source,
  decks,
  profiles,
  ranker,
  pipelines,
  exposure,
  clock,
  logger,
  flags,
  settings,
  backlog,
  tasteApi,
  cfApi,
  experimentsApi,
  metrics,
  builds,
}) {
  /**
   * Runs every filter on the same input and keeps candidates that all of them kept. A filter
   * that fails or times out is skipped (the chain fails open); the candidate source already
   * applies the same exclusions in SQL, and the read path re-checks blocks.
   * @param {import('../ports.js').Viewer} viewer
   * @param {import('../ports.js').Candidate[]} candidates
   */
  async function filter(viewer, candidates) {
    const results = await pipelines.collect(CANDIDATE_FILTERS, { viewer, candidates });
    /** @type {Map<string, string>} */
    const removed = new Map();
    for (const { value } of results) {
      const output = /** @type {import('./filters/filter.js').FilterOutput} */ (value);
      for (const r of output.removed) if (!removed.has(r.userId)) removed.set(r.userId, r.reason);
    }
    return { kept: candidates.filter((c) => !removed.has(c.userId)), removed };
  }

  /**
   * @param {{ userId: string, reason: string }} input
   * @returns {Promise<{ built: boolean, size: number }>}
   */
  return async function buildDeck(input) {
    try {
      return await build(input);
    } catch (error) {
      // Phase 24 (alert "deck builds failing after settings changes"): failures by reason. The
      // job retries; nothing is served from a failed build (the old deck was already dropped).
      metrics?.count(
        'vouch_deck_build_failures_total',
        'Deck builds that threw, by build reason.',
        { reason: String(input.reason ?? 'unknown') },
      );
      throw error;
    }
  };

  /**
   * @param {{ userId: string, reason: string }} input
   * @returns {Promise<{ built: boolean, size: number }>}
   */
  async function build({ userId, reason }) {
    const now = clock.now();
    const started = performance.now();
    const viewer = await source.viewer(userId, now);
    if (!viewer) {
      await decks.drop(userId);
      return { built: false, size: 0 };
    }
    const candidates = await source.candidates(viewer, now, DECK.candidateLimit);
    const { kept, removed } = await filter(viewer, candidates);
    await exposure.prefetch(
      kept.map((c) => c.userId),
      dayKey(now),
    );
    // Congestion counts (Phase 17): a failure only means no one is down-weighted.
    await backlog?.prefetch(kept.map((c) => c.userId)).catch(() => {});
    // The `recs.ranking.v1` kill switch: off ranks as before Phase 17 (dealbreakers stay).
    const v1 =
      (await flags?.isEnabledOr('recs.ranking.v1', { userId }, true).catch(() => true)) ?? true;
    // Learning (Phase 17, Stage 2): loaded only when the flag, the student's setting and Redis allow.
    // Phase 17, Stage 4 (ADR 0062): the student's experiment variant (null = the current settings).
    const experiment = v1 ? await experimentsApi?.variantFor(userId).catch(() => null) : null;
    const learned =
      v1 && tasteApi && experiment?.config.learning !== false
        ? await tasteApi.forBuild(viewer, kept).catch(() => false)
        : false;
    const clustered =
      v1 && cfApi && experiment?.config.cf !== false
        ? await cfApi.forBuild(viewer, kept).catch(() => false)
        : false;
    const seed = Math.floor(Math.random() * 2 ** 31) + 1;
    const scored = await Promise.all(
      kept.map(async (candidate) => ({
        candidate,
        scores: new Map(
          (await pipelines.collect(SCORERS, { viewer, candidate })).map(({ id, value }) => [
            id,
            /** @type {{ score: number, reason: string }} */ (value),
          ]),
        ),
      })),
    );
    if (learned) tasteApi?.release(userId);
    if (clustered) cfApi?.release(userId);
    const deck = ranker.rank(scored, { v1, seed, overrides: experiment?.overrides });
    const byId = new Map(kept.map((c) => [c.userId, c]));
    /** @type {string[]} */
    const why = deck.map((r) => {
      const candidate = byId.get(r.userId);
      return v1 && candidate
        ? encodeReasons(reasonsFor(viewer, candidate, { now, newUserDays: settings.newUserDays }))
        : '';
    });
    // Phase 24 (ADR 0114): the deck carries the settings version it was built for. The write is a
    // compare-and-set: a build that started before a settings change is refused, and a newer
    // build (already queued by the change) replaces it.
    const written = await decks.write(
      userId,
      deck.map((r) => r.userId),
      { slots: deck.map((r) => r.slot ?? 0), why, version: viewer.settingsVersion ?? 0 },
    );
    if (written === false) {
      metrics?.count(
        'vouch_deck_stale_discards_total',
        'Decks discarded because discovery settings changed while they were built or served.',
        { stage: 'build' },
      );
      await builds?.enqueueBuild(userId, 'settings_changed').catch(() => {});
      return { built: false, size: 0 };
    }
    // The read path never builds cards: warm the card cache for the first two pages now, off the
    // request path, so opening the deck is one safety statement and a cache read (ADR 0063).
    // Best effort: a failure here only means the first open builds the cards itself.
    await (async () =>
      profiles?.getCardsFor(
        userId,
        deck.slice(0, DECK.page * 2).map((r) => r.userId),
      ))().catch(() => {});
    metrics?.observe(
      'vouch_deck_build_seconds',
      'Time to build one deck (candidates to Redis), by experiment variant.',
      { variant: experiment?.variant ?? 'none' },
      (performance.now() - started) / 1000,
    );
    logger.debug(
      {
        viewerId: userId,
        reason,
        v1,
        seed,
        exploration: deck.filter((r) => r.slot === 1).length,
        candidates: candidates.length,
        removed: Object.fromEntries(
          [...removed.values()].reduce(
            (counts, why) => counts.set(why, (counts.get(why) ?? 0) + 1),
            new Map(),
          ),
        ),
        deck: deck.slice(0, DECK.page).map((r) => ({
          userId: r.userId,
          total: Number(r.total.toFixed(3)),
          reasons: r.reasons,
        })),
      },
      'deck built',
    );
    return { built: true, size: deck.length };
  }
}
