// @ts-check
import { PIPELINES } from '@vouch/contracts';
import { COVER_FACE_CHECK } from '../application/privacy.js';
import { makeCardQueries, CARD_FIELDS_PIPELINE } from '../application/cards.js';
import { makeDiscoverySettings } from '../application/discovery-settings.js';
import { makeProfileConsumers } from '../application/events.js';
import { makeProfileModeration } from '../application/moderation.js';
import { makeProfileUseCases } from '../application/profile.js';
import { makePrivacyUseCases } from '../application/privacy.js';
import { makeSimpleRecheck } from '../application/simple-recheck.js';
import { makeVisibilityJobs } from '../application/visibility.js';
import { movedKey } from './photo-keys.js';
import { createProfilesStores } from './pg/stores.js';
import { createCardCache } from './redis/card-cache.js';

/** Pipelines are per platform; the owner defines each chain once. */
const definedOn = new WeakSet();

/**
 * Builds the profiles module's dependencies from the registry context. `ctx.deps` holds the
 * public APIs of identity and media (manifest `dependsOn`).
 * @param {any} ctx
 * @returns {import('../ports.js').ProfilesDeps}
 */
export function buildProfilesDeps(ctx) {
  const { config, db, redis, clock, logger, pipelines } = ctx;
  if (!definedOn.has(pipelines)) {
    for (const name of [CARD_FIELDS_PIPELINE, COVER_FACE_CHECK]) {
      const definition = new Map(Object.entries(PIPELINES)).get(name);
      if (!definition) throw new Error(`pipeline ${name} is not in the contracts`);
      pipelines.define(name, {
        failClosed: definition.failClosed,
        stepTimeoutMs: definition.stepTimeoutMs,
      });
    }
    definedOn.add(pipelines);
  }
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('profiles', createProfilesStores),
    // `{ snapshot: true }`: every statement sees one snapshot, so a profile read together with its
    // photos never mixes before and after a photo approval committed in between.
    read: (fn, options) =>
      db.read('profiles', (/** @type {any} */ tx) => fn(createProfilesStores(tx)), options),
    cards: createCardCache({ redis: redis.command, logger: logger.child({ module: 'profiles' }) }),
    identity: ctx.deps.identity,
    media: ctx.deps.media,
    sections: ctx.sections,
    pipelines,
    clock,
    photosMax: config.PHOTOS_MAX,
    // Phase 20 (ADR 0080 to 0084).
    flags: ctx.flags,
    privacyDefault: config.PROFILE_PRIVACY_ENABLED ?? false,
    privacySettings: {
      recheckSeconds: config.PROFILE_PRIVACY_COVER_RECHECK_SECONDS ?? 3600,
      snoozeDays: config.PROFILE_PRIVACY_PROMPT_SNOOZE_DAYS ?? 7,
      moveBatch: config.PROFILE_PRIVACY_MOVE_BATCH ?? 50,
    },
    metrics: ctx.metrics,
    // Phase 24 (ADRs 0113, 0115).
    rateLimiter: ctx.rateLimiter,
    discoverySettings: {
      minActive: config.DISCOVERY_CLUSTER_MIN_ACTIVE ?? 30,
      switchPerDay: config.DISCOVERY_CLUSTER_SWITCH_PER_DAY ?? 10,
      clustersDefault: config.DISCOVERY_CLUSTERS_ENABLED ?? false,
    },
    movedKey,
    // Best effort: the reliable path is the `profile.privacy_changed.v1` consumer and the
    // five-minute tick, which picks up anything a lost job left behind.
    enqueueReconcile: (/** @type {string} */ userId) => {
      void ctx.jobs
        ?.add('profiles.photoVisibility', { userId }, { jobId: `pv-${userId}-${Date.now()}` })
        ?.catch?.((/** @type {unknown} */ err) =>
          logger.warn({ err, module: 'profiles' }, 'could not queue photo visibility job'),
        );
    },
  };
}

/** @param {import('../ports.js').ProfilesDeps} deps */
export function buildProfilesHandlers(deps) {
  const useCases = makeProfileUseCases(deps);
  const cardQueries = makeCardQueries(deps);
  const moderation = makeProfileModeration(deps);
  const privacy = makePrivacyUseCases(deps, {
    ensureProfile: useCases.ensureProfile,
    previewOf: cardQueries.previewOf,
    applyHidden: moderation.applyHidden,
  });
  const discovery = makeDiscoverySettings(deps, { ensureProfile: useCases.ensureProfile });
  return {
    useCases: {
      ...useCases,
      ...privacy,
      listDiscoveryClusters: discovery.listDiscoveryClusters,
      getDiscoverySettings: discovery.getDiscoverySettings,
      putDiscoverySettings: discovery.putDiscoverySettings,
    },
    queries: { ...cardQueries, ...moderation },
    consumers: makeProfileConsumers({ ...deps, createEmptyProfile: useCases.createEmptyProfile }),
    jobs: {
      ...makeVisibilityJobs(deps, privacy),
      // Phase 33: waiting profiles re-checked against the simple rules (flag off = no work).
      simpleRecheck: makeSimpleRecheck(deps),
      // Phase 24 (D15): students follow their college to a new cluster.
      collegeClusters: async () => {
        const synced = await discovery.syncCollegeClusters();
        await discovery.recordFunnel();
        return synced;
      },
    },
  };
}
