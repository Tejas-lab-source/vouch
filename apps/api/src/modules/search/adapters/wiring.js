// @ts-check
import { makeSearch } from '../application/search.js';
import { createSearchCrypto } from './crypto.js';
import { createSearchStores } from './pg/stores.js';

/**
 * Builds search's dependencies (Phase 21). The two secrets are required in production when
 * Search is on (the env guard); elsewhere fixed development values keep the tests deterministic.
 * @param {any} ctx  Registry context.
 */
export function buildSearchDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  const dev = config.NODE_ENV !== 'production';
  const rank =
    config.SEARCH_RANK_SECRET ?? (dev ? 'dev-search-rank-secret-0123456789abcdef' : undefined);
  const log =
    config.SEARCH_LOG_SECRET ?? (dev ? 'dev-search-log-secret-0123456789abcdef' : undefined);
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('search', createSearchStores),
    read: (/** @type {(stores: any) => Promise<any>} */ fn) =>
      db.read('search', (/** @type {any} */ tx) => fn(createSearchStores(tx))),
    storesFor: createSearchStores,
    identity: ctx.deps.identity,
    discovery: ctx.deps.discovery,
    profiles: ctx.deps.profiles,
    matching: ctx.deps.matching,
    safety: ctx.deps.safety,
    flags: ctx.flags,
    metrics: ctx.metrics,
    rateLimiter: ctx.rateLimiter,
    redis: ctx.redis.command,
    crypto: createSearchCrypto(rank, log),
    newId: ctx.newId,
    clock,
    logger: logger.child({ module: 'search' }),
    settings: {
      enabled: config.SEARCH_ENABLED ?? false,
      crossCollegeEnabled: config.SEARCH_CROSS_COLLEGE_ENABLED ?? false,
      perDay: config.SEARCH_PER_DAY ?? 30,
      perMinute: config.SEARCH_PER_MINUTE ?? 6,
      likesPerDay: config.SEARCH_LIKES_PER_DAY ?? 20,
      likeWeeksPerTarget: config.SEARCH_LIKE_WEEKS_PER_TARGET ?? 1,
      logRetentionDays: config.SEARCH_LOG_RETENTION_DAYS ?? 30,
      promptSnoozeDays: 7,
      anomalySameTarget: config.SEARCH_ANOMALY_SAME_TARGET ?? 5,
      anomalyBlockerHits: config.SEARCH_ANOMALY_BLOCKER_HITS ?? 2,
      anomalyVariants: config.SEARCH_ANOMALY_VARIANTS ?? 8,
      anomalyLimitHits: config.SEARCH_ANOMALY_LIMIT_HITS ?? 5,
    },
  };
}

/** @param {import('../ports.js').SearchDeps} deps */
export function buildSearchHandlers(deps) {
  const search = makeSearch(deps);
  return {
    ...search,
    discoverabilityOf: async (/** @type {string} */ userId) =>
      (await deps.read((stores) => stores.settings.find(userId)))?.discoverability ?? null,
  };
}
