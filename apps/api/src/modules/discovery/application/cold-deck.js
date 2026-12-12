// @ts-check
import { collegeAllowed } from '../domain/college.js';
import { mutuallyInterested } from '../domain/deck.js';

/** How many people of a cluster the shared pool holds, and how long it is reused. */
export const COLD_POOL = Object.freeze({ size: 300, ttlMs: 60_000, maxClusters: 200 });
/** @param {import('../ports.js').Viewer} viewer */
const clusterOf = (viewer) => viewer.effectiveClusterId ?? viewer.clusterId;

/** How many ranked, preference-matching people are checked against the student's swipes. */
const COLD_CHECK = 40;

/**
 * The cold deck (Phase 17, ADR 0058): when Redis is unavailable or a student has no deck yet,
 * `GET /v1/deck` serves a small list straight from Postgres instead of an empty page.
 *
 * It is cheap on purpose, because it runs on the request path: one query per cluster per
 * minute reads the cluster's most recently active people, and they are ranked once by the
 * profile scorers that need no viewer (recency, completeness, new user) and cached in this
 * process for 60 seconds. A request then only filters that list in memory by both people's
 * preferences and "only my college", drops what the student already swiped (one query), and the
 * read path re-checks blocks, bans and "only my college" exactly as for a Redis deck.
 * @param {Pick<import('../ports.js').DiscoveryDeps, 'source' | 'ranker' | 'clock' | 'logger'> & { coldScorers?: import('../../../platform/pipelines.js').PipelineStep[] }} deps
 */
export function makeColdDeck({ source, ranker, clock, logger, coldScorers = [] }) {
  /** @type {Map<string, { at: number, ranked: Promise<import('../ports.js').Candidate[]> }>} */
  const pools = new Map();

  /** @param {import('../ports.js').Viewer} viewer */
  async function rank(viewer) {
    // Phase 24 (ADR 0113): the pool of the viewer's effective cluster, visitors included.
    const pool = await source.clusterPool(
      clusterOf(viewer),
      clock.now(),
      COLD_POOL.size,
      viewer.visiting ?? false,
    );
    const scored = await Promise.all(
      pool.map(async (candidate) => {
        /** @type {Map<string, { score: number, reason: string }>} */
        const scores = new Map();
        for (const step of coldScorers) {
          try {
            scores.set(
              step.id,
              /** @type {{ score: number, reason: string }} */ (
                await step.run({ viewer, candidate })
              ),
            );
          } catch {
            // A scorer that fails is skipped, as in a normal build.
          }
        }
        return { candidate, scores };
      }),
    );
    const order = new Map(ranker.rank(scored, { v1: false }).map((r, i) => [r.userId, i]));
    return pool
      .filter((c) => order.has(c.userId))
      .sort(
        (a, b) =>
          /** @type {number} */ (order.get(a.userId)) - /** @type {number} */ (order.get(b.userId)),
      );
  }

  /** @param {import('../ports.js').Viewer} viewer */
  function rankedFor(viewer) {
    const now = clock.now().getTime();
    // Keyed by the effective cluster and whether visitors count, so a kill switch takes effect.
    const key = `${clusterOf(viewer)}:${viewer.visiting ? 1 : 0}`;
    const hit = pools.get(key);
    if (hit && now - hit.at < COLD_POOL.ttlMs) return hit.ranked;
    if (pools.size >= COLD_POOL.maxClusters) pools.clear();
    const ranked = rank(viewer);
    // A failed read is not cached.
    ranked.catch(() => pools.delete(key));
    pools.set(key, { at: now, ranked });
    return ranked;
  }

  /**
   * Ranked ids for this viewer, best first, at most `limit`.
   * @param {import('../ports.js').Viewer} viewer
   * @param {number} limit
   * @returns {Promise<string[]>}
   */
  return async function coldDeck(viewer, limit) {
    const ranked = await rankedFor(viewer);
    const eligible = ranked
      .filter(
        (c) =>
          c.userId !== viewer.userId && mutuallyInterested(viewer, c) && collegeAllowed(viewer, c),
      )
      .slice(0, COLD_CHECK)
      .map((c) => c.userId);
    const swiped = await source.swipedAmong(viewer.userId, eligible);
    const ids = eligible.filter((id) => !swiped.has(id)).slice(0, limit);
    logger.debug({ viewerId: viewer.userId, size: ids.length }, 'cold deck');
    return ids;
  };
}
