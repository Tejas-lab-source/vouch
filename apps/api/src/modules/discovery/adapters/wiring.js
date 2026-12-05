// @ts-check
import { PIPELINES } from '@vouch/contracts';
import { CANDIDATE_FILTERS, makeBuildDeck, SCORERS } from '../application/build-deck.js';
import { makeDiscoveryConsumers } from '../application/consumers.js';
import { makeInteractions } from '../application/interactions.js';
import { excludeBlocked } from '../application/filters/exclude-blocked.js';
import { excludeInactive } from '../application/filters/exclude-inactive.js';
import { excludeSelf } from '../application/filters/exclude-self.js';
import { excludeSwiped } from '../application/filters/exclude-swiped.js';
import { mutualPreferences } from '../application/filters/mutual-preferences.js';
import { dealbreakers } from '../application/filters/dealbreakers.js';
import { sameCollege } from '../application/filters/same-college.js';
import {
  congestion,
  interests,
  intent,
  language,
  lifestyle,
  relationshipStyle,
} from '../application/scorers/profile.js';
import { makeNextCards } from '../application/next-cards.js';
import { completeness } from '../application/scorers/completeness.js';
import { exposureCap } from '../application/scorers/exposure-cap.js';
import { newUser } from '../application/scorers/new-user.js';
import { recency } from '../application/scorers/recency.js';
import { createBuildQueue } from './jobs/builds.js';
import { createCandidateSource } from './pg/candidate-source.js';
import { createHandTunedRanker } from './ranker/hand-tuned.js';
import { createDiscoveryStores } from './pg/stores.js';
import { createDeckStore, createMarks } from './redis/deck-store.js';

const definedOn = new WeakSet();

/**
 * Exposure counts are global per candidate, so one shared, prefetched map serves every
 * concurrent build. It is cleared when the day changes.
 * @param {import('../ports.js').DeckStore} decks
 */
function createExposureCounts(decks) {
  let day = '';
  /** @type {Map<string, number>} */
  let counts = new Map();
  return {
    counts: () => counts,
    /** @param {readonly string[]} ids @param {string} today */
    prefetch: async (ids, today) => {
      if (today !== day) {
        day = today;
        counts = new Map();
      }
      for (const [id, n] of await decks.exposure(ids, today)) counts.set(id, n);
    },
  };
}

/**
 * Unanswered-like counts for the candidates of one build (congestion control). One query serves
 * every concurrent build; entries are replaced per build, never kept.
 * @param {import('../ports.js').CandidateSource} source
 */
function createBacklogCounts(source) {
  /** @type {Map<string, number>} */
  let counts = new Map();
  return {
    counts: () => counts,
    /** @param {readonly string[]} ids */
    prefetch: async (ids) => {
      const found = await source.pendingLikes(ids);
      counts = new Map([...counts, ...found]);
      // A long-running worker must not grow this without bound.
      if (counts.size > 20_000) counts = new Map(found);
    },
  };
}

/**
 * Builds discovery's dependencies, defines the chains it owns and adds its v1 steps.
 * @param {any} ctx  Registry context; `ctx.deps` holds identity, profiles and safety.
 */
export function buildDiscoveryDeps(ctx) {
  const { config, db, redis, jobs, clock, logger, pipelines } = ctx;
  const source = createCandidateSource({ db });
  const decks = createDeckStore({ redis: redis.command });
  const exposure = createExposureCounts(decks);
  const settings = {
    weightBase: config.DISCOVERY_WEIGHT_BASE,
    weightRecency: config.DISCOVERY_WEIGHT_RECENCY,
    weightCompleteness: config.DISCOVERY_WEIGHT_COMPLETENESS,
    weightNewUser: config.DISCOVERY_WEIGHT_NEW_USER,
    recencyHalfLifeHours: config.DISCOVERY_RECENCY_HALF_LIFE_HOURS,
    newUserDays: config.DISCOVERY_NEW_USER_DAYS,
    exposureCap: config.DISCOVERY_EXPOSURE_CAP,
    maxNewUsersTop10: config.DISCOVERY_MAX_NEW_USERS_TOP10,
    maxPhotos: config.PHOTOS_MAX,
    weightIntent: config.DISCOVERY_WEIGHT_INTENT,
    weightInterests: config.DISCOVERY_WEIGHT_INTERESTS,
    weightLifestyle: config.DISCOVERY_WEIGHT_LIFESTYLE,
    weightLanguage: config.DISCOVERY_WEIGHT_LANGUAGE,
    weightStyle: config.DISCOVERY_WEIGHT_STYLE,
    explorationRate: config.RECS_EXPLORATION_RATE,
    congestionPending: config.RECS_CONGESTION_PENDING,
  };
  const backlog = createBacklogCounts(source);
  const safety = ctx.deps.safety;
  // The profile scorers that need no viewer: also what the cold deck ranks by (Phase 17).
  const coldScorers = [
    recency({ clock, halfLifeHours: settings.recencyHalfLifeHours }),
    completeness({ maxPhotos: settings.maxPhotos }),
    newUser({ clock, days: settings.newUserDays }),
  ];

  if (!definedOn.has(pipelines)) {
    const definitions = new Map(Object.entries(PIPELINES));
    for (const name of [CANDIDATE_FILTERS, SCORERS]) {
      const definition = definitions.get(name);
      if (!definition) throw new Error(`pipeline ${name} is not in the contracts`);
      pipelines.define(name, {
        failClosed: definition.failClosed,
        stepTimeoutMs: definition.stepTimeoutMs,
      });
    }
    for (const step of [
      excludeSelf(),
      excludeSwiped({ swipedAmong: source.swipedAmong }),
      excludeBlocked({ blockedAmong: safety.blockPolicy.blockedAmong }),
      excludeInactive({ bannedAmong: safety.bannedAmong }),
      mutualPreferences(),
      sameCollege(),
      dealbreakers(),
    ]) {
      pipelines.contribute(CANDIDATE_FILTERS, step);
    }
    for (const step of [
      ...coldScorers,
      exposureCap({ cap: settings.exposureCap, counts: exposure.counts }),
      // Phase 17 (ADR 0059): profile scorers and congestion control.
      intent(),
      interests(),
      lifestyle(),
      language(),
      relationshipStyle(),
      congestion({ threshold: settings.congestionPending, counts: backlog.counts }),
    ]) {
      pipelines.contribute(SCORERS, step);
    }
    definedOn.add(pipelines);
  }

  /** @type {import('../ports.js').DiscoveryDeps & import('../ports.js').TrackingDeps & { exposure: typeof exposure, backlog: typeof backlog, coldScorers: import('../../../platform/pipelines.js').PipelineStep[] }} */
  const deps = {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('discovery', createDiscoveryStores),
    source,
    decks,
    ranker: createHandTunedRanker(settings),
    settings,
    pipelines,
    safety,
    profiles: ctx.deps.profiles,
    identity: ctx.deps.identity,
    builds: createBuildQueue({ jobs }),
    clock,
    logger: logger.child({ module: 'discovery' }),
    exposure,
    backlog,
    coldScorers,
    // Phase 16 (ADRs 0054–0056): interaction tracking.
    flags: ctx.flags,
    rateLimiter: ctx.rateLimiter,
    metrics: ctx.metrics,
    marks: createMarks({ redis: redis.command }),
    read: (/** @type {any} */ fn) =>
      db.read('discovery', (/** @type {any} */ tx) => fn(createDiscoveryStores(tx))),
    tracking: {
      enabledByDefault: config.RECS_TRACKING_ENABLED,
      retentionDays: config.INTERACTIONS_RETENTION_DAYS,
      impressionRetentionDays: config.INTERACTIONS_IMPRESSION_RETENTION_DAYS,
      partitionsAhead: config.INTERACTIONS_PARTITIONS_AHEAD,
      batchMax: config.SIGNALS_BATCH_MAX,
      perMinute: config.SIGNALS_PER_MINUTE,
    },
  };
  return deps;
}

/** @param {ReturnType<typeof buildDiscoveryDeps>} deps */
export function buildDiscoveryHandlers(deps) {
  const interactions = makeInteractions(deps);
  return {
    ...makeNextCards(deps),
    buildDeck: makeBuildDeck(deps),
    consumers: makeDiscoveryConsumers(deps),
    interactions,
    postSignals: interactions.postSignals,
  };
}
