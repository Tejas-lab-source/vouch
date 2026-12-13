// @ts-check
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { makeCommon } from '../application/common.js';
import { makeEvents } from '../application/events.js';
import { makeHosts } from '../application/hosts.js';
import { makeJoins } from '../application/joins.js';
import { makeLifecycle } from '../application/lifecycle.js';
import { makeRatings } from '../application/ratings.js';
import { makeStaff } from '../application/staff.js';
import { createEventsStores } from './pg/stores.js';

/**
 * Builds the events module's dependencies (Phase 23). Every number is tunable (`EVENTS_*`); the
 * three flags default from `EVENTS_ENABLED`, `EVENTS_PRIVATE_VENUES_ENABLED` and
 * `EVENTS_TRIPS_ENABLED`, all false.
 * @param {any} ctx  Registry context.
 */
export function buildEventsDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('events', createEventsStores),
    read: (/** @type {(stores: any) => Promise<any>} */ fn) =>
      db.read('events', (/** @type {any} */ tx) => fn(createEventsStores(tx))),
    storesFor: createEventsStores,
    identity: ctx.deps.identity,
    profiles: ctx.deps.profiles,
    safety: ctx.deps.safety,
    gossip: ctx.deps.gossip,
    media: ctx.deps.media,
    notifications: ctx.deps.notifications,
    flags: ctx.flags,
    metrics: ctx.metrics,
    rateLimiter: ctx.rateLimiter,
    newId: ctx.newId,
    clock,
    logger: logger.child({ module: 'events' }),
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    settings: {
      enabled: config.EVENTS_ENABLED ?? false,
      privateVenuesEnabled: config.EVENTS_PRIVATE_VENUES_ENABLED ?? false,
      tripsEnabled: config.EVENTS_TRIPS_ENABLED ?? false,
      addressRevealHours: config.EVENTS_ADDRESS_REVEAL_HOURS ?? 3,
      addressAfterHours: config.EVENTS_ADDRESS_AFTER_HOURS ?? 6,
      addressPurgeHours: config.EVENTS_ADDRESS_PURGE_HOURS ?? 48,
      probationEvents: config.EVENTS_PROBATION_EVENTS ?? 3,
      minAccountAgeDays: config.EVENTS_MIN_ACCOUNT_AGE_DAYS ?? 30,
      goodStandingDays: config.EVENTS_GOOD_STANDING_DAYS ?? 90,
      createPerDay: config.EVENTS_CREATE_PER_DAY ?? 3,
      joinPerDay: config.EVENTS_JOIN_PER_DAY ?? 20,
      reportsPerDay: config.EVENTS_REPORTS_PER_DAY ?? 10,
      feedPerPage: config.EVENTS_FEED_PER_PAGE ?? 2,
      archiveDays: config.EVENTS_ARCHIVE_DAYS ?? 30,
      documentRetentionDays: config.EVENTS_DOCUMENT_RETENTION_DAYS ?? 30,
      ratingDays: config.EVENTS_RATING_DAYS ?? 7,
      reminderHours: config.EVENTS_REMINDER_HOURS ?? 2,
      pauseUpheldReports: config.EVENTS_PAUSE_UPHELD_REPORTS ?? 2,
      pauseWindowDays: config.EVENTS_PAUSE_WINDOW_DAYS ?? 60,
      pauseMinRating: config.EVENTS_PAUSE_MIN_RATING ?? 2.5,
      pauseMinRatings: config.EVENTS_PAUSE_MIN_RATINGS ?? 5,
      emergencyNumbers: config.EVENTS_EMERGENCY_NUMBERS ?? '',
      agreementVersion: '2026-12-draft',
    },
  };
}

/** @param {any} deps */
export function buildEventsHandlers(deps) {
  const common = makeCommon(deps);
  const events = makeEvents(deps, common);
  const joins = makeJoins(deps, common, events);
  const hosts = makeHosts(deps, common, events);
  const ratings = makeRatings(deps, common);
  const staff = makeStaff(deps, common, events);
  const lifecycle = makeLifecycle(deps, common, events, joins, ratings);
  return {
    config: hosts.config,
    getHost: hosts.getHost,
    apply: hosts.apply,
    createUpload: hosts.createUpload,
    getSettings: hosts.getSettings,
    putSettings: hosts.putSettings,
    list: events.list,
    mine: events.mine,
    get: events.get,
    create: events.create,
    update: events.update,
    cancel: events.cancel,
    requestJoin: joins.request,
    cancelJoin: joins.cancel,
    setAttendance: joins.setHide,
    listRequests: joins.listRequests,
    decideRequests: joins.decide,
    attendees: joins.attendees,
    markAttendance: joins.mark,
    removeAttendee: joins.remove,
    address: joins.address,
    rate: ratings.rate,
    // jobs and consumers
    tick: lifecycle.tick,
    notifyAddressReady: joins.notifyAddressReady,
    consumers: lifecycle.consumers,
    // Phase 26: club events, created and listed through the clubs module.
    createForClub: events.create,
    clubEvents: events.clubEvents,
    feedItems: lifecycle.feedItems,
    feedPage: lifecycle.feedPage,
    exportFor: lifecycle.exportFor,
    // staff (wrapped by the admin module)
    hostApplications: hosts.admin,
    approvals: staff.approvals,
    flags: ratings.admin,
    catalog: staff.catalog,
    addressAccess: staff.addressAccess,
    contentEvidenceStep: staff.contentEvidenceStep,
    contentActionStep: staff.contentActionStep,
  };
}
