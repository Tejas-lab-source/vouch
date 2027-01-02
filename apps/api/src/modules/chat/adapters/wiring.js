// @ts-check
import { PIPELINES } from '@vouch/contracts';
import { reportEvidenceStep } from '../application/evidence.js';
import { makeChatConsumers } from '../application/consumers.js';
import { makeConversations } from '../application/conversations.js';
import { makeChatExport } from '../application/export.js';
import { makeConversationExport } from '../application/conversation-export.js';
import { MESSAGE_FILTERS, messageFilterSteps } from '../application/filters.js';
import { makeChatRetention } from '../application/retention.js';
import { makeGames } from '../application/games.js';
import { makeGameDecks } from '../application/game-decks.js';
import { makeMeet } from '../application/meet.js';
import { makeSend } from '../application/send.js';
import { makeSync } from '../application/sync.js';
import { createChatStores } from './pg/stores.js';
import { createPresence } from './redis/presence.js';

/** Filter steps that query get more than the 50 ms default (they still fail closed). */
const QUERY_STEP_TIMEOUT_MS = 500;
const definedOn = new WeakSet();

/**
 * Builds chat's dependencies, defines `chat.messageFilters` and adds its v1 steps.
 * @param {any} ctx  `ctx.deps` holds identity, profiles, safety and matching.
 * @returns {import('../ports.js').ChatDeps}
 */
export function buildChatDeps(ctx) {
  const { config, db, redis, clock, logger, pipelines } = ctx;
  /** @type {import('../ports.js').ChatDeps} */
  const deps = {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('chat', createChatStores),
    read: (fn) => db.read('chat', (/** @type {any} */ tx) => fn(createChatStores(tx))),
    presence: createPresence({ redis: redis.command }),
    sockets: ctx.sockets,
    rateLimiter: ctx.rateLimiter,
    pipelines,
    identity: ctx.deps.identity,
    profiles: ctx.deps.profiles,
    safety: ctx.deps.safety,
    matching: ctx.deps.matching,
    settings: {
      messagesPerMinute: config.RATE_LIMIT_MESSAGES_MINUTE,
      maxLinksPerMessage: config.CHAT_MAX_LINKS_PER_MESSAGE,
      linksAfterMessages: config.CHAT_LINKS_AFTER_MESSAGES,
      chatScan: config.CHAT_SCAN ?? true,
      // Phase 27: age-based message purge, off (keep forever) unless CHAT_RETENTION_DAYS is set.
      retentionDays: config.CHAT_RETENTION_DAYS ?? null,
    },
    clock,
    metrics: ctx.metrics,
    newId: ctx.newId,
    logger: logger.child({ module: 'chat' }),
    // Phase 34 (Meet here): off unless a stored flag turns it on.
    meet: {
      enabled: (/** @type {string} */ userId) =>
        ctx.flags
          ? ctx.flags.isEnabledOr('meet_here.v1', { userId }, false).catch(() => false)
          : Promise.resolve(false),
    },
    games: {
      // Phase 22 (ADR 0095): off unless a stored flag (allowlist rollout) or the env default turns it on.
      enabled: (userId) =>
        ctx.flags
          .isEnabledOr('chat.games.v1', { userId }, config.CHAT_GAMES_ENABLED ?? false)
          .catch(() => false),
      nudgesEnabled: () =>
        ctx.flags
          .isEnabledOr('chat.games.nudges', {}, config.CHAT_GAMES_NUDGES_ENABLED ?? false)
          .catch(() => false),
      inviteTtlHours: config.CHAT_GAMES_INVITE_TTL_HOURS ?? 24,
      invitesPerDay: config.CHAT_GAMES_INVITES_PER_DAY ?? 6,
      idleHours: config.CHAT_GAMES_IDLE_HOURS ?? 72,
      inactiveDays: config.CHAT_GAMES_INACTIVE_DAYS ?? 5,
      nudgesPerUserPerDay: config.CHAT_GAMES_NUDGES_PER_USER_PER_DAY ?? 2,
      actionsPerMinute: config.CHAT_GAMES_ACTIONS_PER_MINUTE ?? 60,
    },
  };
  if (!definedOn.has(pipelines)) {
    const definition = new Map(Object.entries(PIPELINES)).get(MESSAGE_FILTERS);
    if (!definition) throw new Error(`pipeline ${MESSAGE_FILTERS} is not in the contracts`);
    pipelines.define(MESSAGE_FILTERS, {
      failClosed: definition.failClosed,
      stepTimeoutMs: definition.stepTimeoutMs,
    });
    const steps = messageFilterSteps({
      countBySender: (conversationId, senderId) =>
        deps.read((stores) =>
          stores.messages.countBySender(conversationId, senderId, deps.settings.linksAfterMessages),
        ),
      isBlocked: deps.safety.blockPolicy.isBlocked,
      limits: {
        maxPerMessage: deps.settings.maxLinksPerMessage,
        freeAfter: deps.settings.linksAfterMessages,
      },
    });
    for (const step of steps) {
      pipelines.contribute(MESSAGE_FILTERS, {
        ...step,
        ...(step.id === 'chat.length' ? {} : { timeoutMs: QUERY_STEP_TIMEOUT_MS }),
      });
    }
    definedOn.add(pipelines);
  }
  return deps;
}

/** @param {import('../ports.js').ChatDeps} deps */
export function buildChatHandlers(deps) {
  /** @type {{ fn?: (...a: any[]) => Promise<unknown> }} */
  const hook = {};
  const conversations = makeConversations({
    ...deps,
    onConversationClosed: async (...a) => void (await hook.fn?.(...a)),
  });
  const helpers = { ...deps, ...conversations };
  const games = makeGames(helpers);
  const meet = makeMeet(/** @type {any} */ (helpers));
  hook.fn = async (stores, id, afterCommit, emit) => {
    await games.endForClosedConversation(stores, id, afterCommit, emit);
    // Phase 34: an open meeting plan closes with its chat (block, unmatch, ban, deletion).
    await meet.closeMeetForConversation(stores, id, afterCommit);
  };
  const decks = makeGameDecks(helpers);
  return {
    ...conversations,
    ...games,
    ...decks,
    ...meet,
    ...makeSend(helpers),
    ...makeSync(helpers),
    consumers: makeChatConsumers(helpers),
    purgeClosed: makeChatRetention({ ...deps, purgeMeetStatuses: meet.purgeMeetStatuses }),
    exportFor: makeChatExport(deps),
    exportConversation: makeConversationExport(deps),
    presence: deps.presence,
    reportEvidence: reportEvidenceStep(helpers),
  };
}
