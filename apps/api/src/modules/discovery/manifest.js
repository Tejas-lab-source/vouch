// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createDiscoveryApi } from './api.js';

const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildDiscoveryDeps, buildDiscoveryHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildDiscoveryHandlers(buildDiscoveryDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {any} ctx @param {string} event */
async function handlerFor(ctx, event) {
  const { discoveryEventHandlers } = await import('./adapters/events/consumers.js');
  const handlers = await handlersOf(ctx);
  return discoveryEventHandlers(
    handlers.consumers,
    handlers.interactions.consumers,
    handlers.taste.consumers,
    handlers.experiments.consumers,
  ).get(event);
}

export default defineModule({
  name: 'discovery',
  version: 1,
  dependsOn: ['identity', 'profiles', 'safety'],
  api: async (/** @type {any} */ ctx) => createDiscoveryApi(await handlersOf(ctx)),
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { discoveryRoutes } = await import('./adapters/http/routes.js');
      return discoveryRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'user.blocked.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.blocked.v1'),
    'match.created.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'match.created.v1'),
    'profile.updated.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'profile.updated.v1'),
    // Phase 24 (ADR 0114): a settings change drops the deck and refuses older builds.
    'discovery.settings_changed.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'discovery.settings_changed.v1'),
    'photo.approved.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'photo.approved.v1'),
    // Phase 16 (ADRs 0053, 0054): the first deck, and the interaction log.
    'profile.onboarded.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'profile.onboarded.v1'),
    'deck.served.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'deck.served.v1'),
    'discovery.signals.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'discovery.signals.v1'),
    'swipe.recorded.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'swipe.recorded.v1'),
    'match.unmatched.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'match.unmatched.v1'),
    'conversation.milestone.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'conversation.milestone.v1'),
    'report.created.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'report.created.v1'),
    'user.deleted.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.deleted.v1'),
  },
  exports: async (/** @type {any} */ ctx) => {
    const handlers = await handlersOf(ctx);
    // Phase 17 (ADR 0060): the student's taste summary in plain words, beside their activity.
    return async (/** @type {string} */ userId) => ({
      ...(await handlers.interactions.exportFor(userId)),
      recommendations: {
        ...(await handlers.taste.exportFor(userId)),
        ...(await handlers.cf.exportFor(userId)),
        ...(await handlers.experiments.exportFor(userId)),
      },
    });
  },
  admin: {
    panels: async () => (await import('./adapters/admin-panels.js')).discoveryPanels,
  },
  jobs: {
    queue: 'fast',
    handlers: {
      'discovery.buildDeck': async (/** @type {any} */ ctx) => {
        const { buildDeck } = await handlersOf(ctx);
        return (/** @type {{ data: { userId: string, reason: string } }} */ job) =>
          buildDeck(job.data);
      },
      'discovery.tasteSnapshot': async (/** @type {any} */ ctx) => {
        const { taste } = await handlersOf(ctx);
        return () => taste.snapshot();
      },
      'discovery.metricsDaily': async (/** @type {any} */ ctx) => {
        const { experiments } = await handlersOf(ctx);
        return () => experiments.metricsDaily();
      },
      'discovery.fairnessMonthly': async (/** @type {any} */ ctx) => {
        const { experiments } = await handlersOf(ctx);
        return () => experiments.fairnessMonthly();
      },
      'discovery.interactionsMaintenance': async (/** @type {any} */ ctx) => {
        const { interactions } = await handlersOf(ctx);
        return () => interactions.maintenance();
      },
    },
  },
  schedules: [
    // Phase 17, Stage 2 (ADR 0060): taste counters from Redis to Postgres.
    // Phase 33, Stage 7: statistics only; skipped while learning is off or nobody is online.
    {
      id: 'discovery.taste-snapshot',
      cron: '*/5 * * * *',
      job: 'discovery.tasteSnapshot',
      flag: 'recs.learning',
      quiet: 'skip',
    },
    // Phase 17, Stage 4 (ADR 0062): daily metrics per variant; the fairness report on the 2nd.
    { id: 'discovery.metrics-daily', cron: '17 0 * * *', job: 'discovery.metricsDaily' },
    { id: 'discovery.fairness-monthly', cron: '47 1 2 * *', job: 'discovery.fairnessMonthly' },
    {
      id: 'discovery.interactions-maintenance',
      cron: '41 3 * * *',
      job: 'discovery.interactionsMaintenance',
    },
  ],
  migrations: new URL('./migrations', import.meta.url),
});
