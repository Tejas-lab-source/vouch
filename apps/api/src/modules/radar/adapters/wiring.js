// @ts-check
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import { makeRadar } from '../application/radar.js';
import { createRadarCrypto } from './crypto.js';
import { createLiveStore } from './redis/live.js';
import { createRadarStores } from './pg/stores.js';

/**
 * Without the two secrets Radar works only outside production (fixed development keys), so a
 * deployment that forgot them has Radar switched off rather than keyed with a known secret.
 */
const DEV_ZONE_SECRET = 'dev-only-radar-zone-secret-0000000000000000';
const DEV_ANGLE_SECRET = 'dev-only-radar-angle-secret-000000000000000';

/**
 * Builds the radar module's dependencies (Phase 18).
 * @param {any} ctx  Registry context.
 */
export function buildRadarDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  const dev = config.NODE_ENV !== 'production';
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('radar', createRadarStores),
    read: (/** @type {(stores: any) => Promise<any>} */ fn) =>
      db.read('radar', (/** @type {any} */ tx) => fn(createRadarStores(tx))),
    storesFor: createRadarStores,
    live: createLiveStore(ctx.redis.command),
    crypto: createRadarCrypto(
      config.RADAR_ZONE_SECRET ?? (dev ? DEV_ZONE_SECRET : undefined),
      config.RADAR_ANGLE_SECRET ?? (dev ? DEV_ANGLE_SECRET : undefined),
    ),
    identity: ctx.deps.identity,
    discovery: ctx.deps.discovery,
    matching: ctx.deps.matching,
    profiles: ctx.deps.profiles,
    safety: ctx.deps.safety,
    flags: ctx.flags,
    metrics: ctx.metrics,
    rateLimiter: ctx.rateLimiter,
    newId: ctx.newId,
    clock,
    logger: logger.child({ module: 'radar' }),
    settings: {
      enabled: config.RADAR_ENABLED ?? false,
      sessionMinutes: config.RADAR_SESSION_MINUTES ?? 60,
      sessionMaxMinutes: config.RADAR_SESSION_MAX_MINUTES ?? 120,
      pingMinSeconds: config.RADAR_PING_MIN_SECONDS ?? 45,
      presenceTtlSeconds: config.RADAR_PRESENCE_TTL_SECONDS ?? 900,
      activeNowSeconds: config.RADAR_ACTIVE_NOW_SECONDS ?? 180,
      onMaxHours: config.RADAR_ON_MAX_HOURS ?? 12,
      maxAccuracyM: config.RADAR_MAX_ACCURACY_M ?? 200,
      zonesMax: config.RADAR_ZONES_MAX ?? 5,
      zoneKeyId: config.RADAR_ZONE_KEY_ID ?? 1,
      crowdMin: config.RADAR_CROWD_MIN ?? 3,
      nearbyPerMinute: config.RADAR_NEARBY_PER_MINUTE ?? 12,
      wavesPerHour: config.RADAR_WAVES_PER_HOUR ?? 20,
      wavesPerDay: config.RADAR_WAVES_PER_DAY ?? 30,
      maxCellsPerHour: config.RADAR_MAX_CELLS_PER_HOUR ?? 4,
      maxCellsPerDay: config.RADAR_MAX_CELLS_PER_DAY ?? 12,
      mapMinPeople: config.RADAR_MAP_MIN_PEOPLE ?? 5,
      mapRefreshSeconds: config.RADAR_MAP_REFRESH_SECONDS ?? 300,
      offsetM: config.RADAR_OFFSET_M ?? 150,
      maxSpeedMps: config.RADAR_MAX_SPEED_MPS ?? 30,
      anomalyRestrictCount: config.RADAR_ANOMALY_RESTRICT_COUNT ?? 3,
      zoneSecret: config.RADAR_ZONE_SECRET ?? (dev ? DEV_ZONE_SECRET : undefined),
      angleSecret: config.RADAR_ANGLE_SECRET ?? (dev ? DEV_ANGLE_SECRET : undefined),
      consentVersion: RADAR_CONSENT_VERSION,
    },
  };
}

/** @param {ReturnType<typeof buildRadarDeps>} deps */
export function buildRadarHandlers(deps) {
  const radar = makeRadar(deps);
  return {
    ...radar,
    /** @param {string} userId */
    endSession: (userId) => deps.live.end(userId),
    live: deps.live,
  };
}
