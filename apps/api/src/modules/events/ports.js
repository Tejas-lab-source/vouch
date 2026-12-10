// @ts-check

/**
 * What the events module needs from outside, built in `adapters/wiring.js` (Phase 23).
 * @typedef {object} EventsSettings
 * @property {boolean} enabled  EVENTS_ENABLED (default of `events.v1`)
 * @property {boolean} privateVenuesEnabled  default of `events.private_venues`
 * @property {boolean} tripsEnabled  default of `events.trips`
 * @property {number} addressRevealHours @property {number} addressAfterHours @property {number} addressPurgeHours
 * @property {number} probationEvents @property {number} minAccountAgeDays @property {number} goodStandingDays
 * @property {number} createPerDay @property {number} joinPerDay @property {number} reportsPerDay
 * @property {number} feedPerPage @property {number} archiveDays @property {number} ratingDays
 * @property {number} documentRetentionDays  EVENTS_DOCUMENT_RETENTION_DAYS (organiser documents)
 * @property {number} reminderHours @property {number} pauseUpheldReports @property {number} pauseWindowDays
 * @property {number} pauseMinRating @property {number} pauseMinRatings
 * @property {string} emergencyNumbers @property {string} agreementVersion
 */

/**
 * @typedef {object} EventsDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {{ run: <T>(fn: (c: { tx: any, stores: any, emit: any }) => Promise<T>) => Promise<T> }} uow
 * @property {(fn: (stores: any) => Promise<any>) => Promise<any>} read
 * @property {any} identity @property {any} profiles @property {any} safety @property {any} gossip
 * @property {any} media @property {any} notifications @property {any} flags @property {any} metrics
 * @property {any} rateLimiter @property {any} pii
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {EventsSettings} settings
 */

export {};
