// @ts-check
import { GOSSIP_CONSENT_VERSION } from '@vouch/contracts';
import { makeGossip } from '../application/posts.js';
import { makeLifecycle } from '../application/lifecycle.js';
import { makeStaff } from '../application/staff.js';
import { createFakeModeration } from './moderation/fake.js';
import { createOpenAiModeration } from './moderation/openai.js';
import { createGossipStores } from './pg/stores.js';

/** @param {string | undefined} json @param {any} fallback */
const parse = (json, fallback) => {
  if (!json) return fallback;
  try {
    return JSON.parse(json);
  } catch {
    return fallback;
  }
};

/**
 * The text-moderation provider. In production with Gossip on, the env guard already refused
 * `fake` and a missing key; if either still arrives here the provider is one that always fails,
 * so every post is held (fail closed), never published.
 * @param {any} config
 * @returns {import('../ports.js').TextModeration}
 */
function providerOf(config) {
  if (config.TEXT_MODERATION_PROVIDER === 'openai' && config.OPENAI_API_KEY) {
    return createOpenAiModeration({
      apiKey: config.OPENAI_API_KEY,
      model: config.OPENAI_MODERATION_MODEL ?? 'omni-moderation-latest',
      endpoint: config.OPENAI_MODERATION_ENDPOINT,
      timeoutMs: config.OPENAI_MODERATION_TIMEOUT_MS ?? 5000,
    });
  }
  if (config.TEXT_MODERATION_PROVIDER === 'openai' || config.NODE_ENV === 'production') {
    return {
      name: 'unavailable',
      classify: async () => {
        const { ModerationFailure } = await import('../domain/model-result.js');
        throw new ModerationFailure('error');
      },
    };
  }
  return createFakeModeration();
}

/**
 * Builds gossip's dependencies (Phase 19).
 * @param {any} ctx  Registry context.
 */
export function buildGossipDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('gossip', createGossipStores),
    read: (/** @type {(stores: any) => Promise<any>} */ fn) =>
      db.read('gossip', (/** @type {any} */ tx) => fn(createGossipStores(tx))),
    storesFor: createGossipStores,
    identity: ctx.deps.identity,
    safety: ctx.deps.safety,
    moderation: providerOf(config),
    flags: ctx.flags,
    metrics: ctx.metrics,
    rateLimiter: ctx.rateLimiter,
    jobs: ctx.jobs,
    newId: ctx.newId,
    clock,
    logger: logger.child({ module: 'gossip' }),
    settings: {
      enabled: config.GOSSIP_ENABLED ?? false,
      minAccountAgeDays: config.GOSSIP_MIN_ACCOUNT_AGE_DAYS ?? 7,
      postsPerDay: config.GOSSIP_POSTS_PER_DAY ?? 3,
      cooldownMinutes: config.GOSSIP_COOLDOWN_MINUTES ?? 10,
      minChars: config.GOSSIP_MIN_CHARS ?? 10,
      maxChars: config.GOSSIP_MAX_CHARS ?? 500,
      postTtlHours: config.GOSSIP_POST_TTL_HOURS ?? 168,
      purgeDays: config.GOSSIP_PURGE_DAYS ?? 30,
      blockedRetentionDays: config.GOSSIP_BLOCKED_RETENTION_DAYS ?? 30,
      legalRetentionDays: config.LEGAL_RETENTION_DAYS ?? 365,
      feedDelayMinutes: config.GOSSIP_FEED_DELAY_MINUTES ?? 60,
      feedPerPage: config.GOSSIP_FEED_PER_PAGE ?? 2,
      feedCacheSeconds: config.GOSSIP_FEED_CACHE_SECONDS ?? 30,
      autorestrictBlocked: config.GOSSIP_AUTORESTRICT_BLOCKED ?? 3,
      reportsHideWeight: config.GOSSIP_REPORTS_HIDE_WEIGHT ?? 3,
      postPerMinute: config.GOSSIP_POST_PER_MINUTE ?? 10,
      readPerMinute: config.GOSSIP_READ_PER_MINUTE ?? 60,
      precheckPerMinute: config.GOSSIP_PRECHECK_PER_MINUTE ?? 30,
      reactPerMinute: config.GOSSIP_REACT_PER_MINUTE ?? 60,
      reportsPerHour: config.GOSSIP_REPORTS_PER_HOUR ?? 10,
      moderationAttempts: config.GOSSIP_MODERATION_ATTEMPTS ?? 4,
      moderationDailyQuota: config.GOSSIP_MODERATION_DAILY_QUOTA ?? 20_000,
      blockScore: config.GOSSIP_MODERATION_BLOCK_SCORE ?? 0.5,
      holdScore: config.GOSSIP_MODERATION_HOLD_SCORE ?? 0.15,
      thresholds: parse(config.GOSSIP_MODERATION_THRESHOLDS_JSON, {}),
      namesCacheSeconds: config.GOSSIP_NAMES_CACHE_SECONDS ?? 300,
      rollRegex: config.GOSSIP_ROLL_REGEX,
      safetyHelpUrl: config.GOSSIP_SAFETY_HELP_URL,
      supportEmail: config.SUPPORT_EMAIL,
      supportSelfHarm: parse(config.GOSSIP_SUPPORT_SELF_HARM_JSON, null),
      supportSexualViolence: parse(config.GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON, null),
      consentVersion: GOSSIP_CONSENT_VERSION,
    },
  };
}

/** @param {import('../ports.js').GossipDeps} deps */
export function buildGossipHandlers(deps) {
  const gossip = makeGossip(deps);
  const staff = makeStaff(deps, gossip);
  const lifecycle = makeLifecycle(deps, gossip, staff);
  return { ...gossip, staff, ...lifecycle };
}
