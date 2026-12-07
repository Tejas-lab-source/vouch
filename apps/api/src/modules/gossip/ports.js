// @ts-check

/**
 * Layer 2 provider (ADR 0073). Receives only the post text.
 * @typedef {object} TextModeration
 * @property {string} name
 * @property {(text: string) => Promise<import('./domain/model-result.js').ModelResult>} classify
 *   Throws `ModerationFailure` for every failure (timeout, 429, quota, error, malformed).
 */

/**
 * @typedef {object} GossipSettings
 * @property {boolean} enabled  GOSSIP_ENABLED (the default of the `gossip.v1` flag)
 * @property {number} minAccountAgeDays @property {number} postsPerDay @property {number} cooldownMinutes
 * @property {number} minChars @property {number} maxChars @property {number} postTtlHours
 * @property {number} purgeDays @property {number} blockedRetentionDays @property {number} legalRetentionDays
 * @property {number} feedDelayMinutes @property {number} feedPerPage @property {number} feedCacheSeconds
 * @property {number} autorestrictBlocked @property {number} reportsHideWeight
 * @property {number} postPerMinute @property {number} readPerMinute @property {number} precheckPerMinute @property {number} reactPerMinute @property {number} reportsPerHour
 * @property {number} moderationAttempts @property {number} moderationDailyQuota
 * @property {number} blockScore @property {number} holdScore @property {Record<string, number>} thresholds
 * @property {number} namesCacheSeconds @property {string | undefined} rollRegex
 * @property {string | undefined} safetyHelpUrl @property {string} supportEmail
 * @property {any} supportSelfHarm @property {any} supportSexualViolence
 * @property {string} consentVersion
 */

/**
 * What the gossip module needs from outside, built in `adapters/wiring.js` (Phase 19).
 * @typedef {object} GossipDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ReturnType<typeof import('./adapters/pg/stores.js').createGossipStores>>} uow
 * @property {<T>(fn: (stores: ReturnType<typeof import('./adapters/pg/stores.js').createGossipStores>) => Promise<T>) => Promise<T>} read
 * @property {(tx: import('postgres').TransactionSql) => ReturnType<typeof import('./adapters/pg/stores.js').createGossipStores>} storesFor
 * @property {any} identity  identity's public API
 * @property {any} safety  safety's public API
 * @property {TextModeration} moderation
 * @property {any} flags
 * @property {any} metrics
 * @property {any} rateLimiter
 * @property {any} jobs
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {GossipSettings} settings
 */

export {};
