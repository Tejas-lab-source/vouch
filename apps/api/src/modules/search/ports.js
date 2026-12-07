// @ts-check

/**
 * @typedef {object} SearchSettings
 * @property {boolean} enabled  SEARCH_ENABLED (the default of the `search.v1` flag)
 * @property {boolean} crossCollegeEnabled  SEARCH_CROSS_COLLEGE_ENABLED (default of `search.cross_college`)
 * @property {number} perDay @property {number} perMinute @property {number} likesPerDay
 * @property {number} likeWeeksPerTarget @property {number} logRetentionDays @property {number} promptSnoozeDays
 * @property {number} anomalySameTarget @property {number} anomalyBlockerHits
 * @property {number} anomalyVariants @property {number} anomalyLimitHits
 */

/**
 * What the search module needs from outside, built in `adapters/wiring.js` (Phase 21).
 * @typedef {object} SearchDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ReturnType<typeof import('./adapters/pg/stores.js').createSearchStores>>} uow
 * @property {<T>(fn: (stores: ReturnType<typeof import('./adapters/pg/stores.js').createSearchStores>) => Promise<T>) => Promise<T>} read
 * @property {(tx: import('postgres').TransactionSql) => ReturnType<typeof import('./adapters/pg/stores.js').createSearchStores>} storesFor
 * @property {any} identity  identity's public API
 * @property {any} discovery  discovery's public API (`eligibleAmong`)
 * @property {any} profiles  profiles' public API (`getCardsFor`)
 * @property {any} matching  matching's public API (`searchLike`)
 * @property {any} safety  safety's public API (restrictions)
 * @property {any} flags
 * @property {any} metrics
 * @property {any} rateLimiter
 * @property {any} redis  an ioredis client
 * @property {ReturnType<typeof import('./adapters/crypto.js').createSearchCrypto>} crypto
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {SearchSettings} settings
 */

export {};
