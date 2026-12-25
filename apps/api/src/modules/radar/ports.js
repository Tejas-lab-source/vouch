// @ts-check

/**
 * What the radar module needs from outside, built in `adapters/wiring.js` (Phase 18).
 * @typedef {object} RadarDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ReturnType<typeof import('./adapters/pg/stores.js').createRadarStores>>} uow
 * @property {<T>(fn: (stores: ReturnType<typeof import('./adapters/pg/stores.js').createRadarStores>) => Promise<T>) => Promise<T>} read
 * @property {(tx: import('postgres').TransactionSql) => ReturnType<typeof import('./adapters/pg/stores.js').createRadarStores>} storesFor
 * @property {import('./adapters/redis/live.js').LiveStore} live
 * @property {ReturnType<typeof import('./adapters/crypto.js').createRadarCrypto>} crypto  Keyed hashes (private zones).
 * @property {any} identity  identity's public API
 * @property {any} safety  safety's public API
 * @property {any} discovery  discovery's public API (`eligibleAmong`)
 * @property {any} matching  matching's public API (`waveLike`, Phase 29: `radarSwipe`, `radarLikesIn`, `hasPendingRadarLike`)
 * @property {any} profiles  profiles' public API (`getCardsFor`)
 * @property {any} flags
 * @property {any} metrics
 * @property {any} rateLimiter
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {import('./application/radar.js').RadarSettings} settings
 */

export {};
