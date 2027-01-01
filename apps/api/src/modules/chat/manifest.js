// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createChatApi } from './api.js';

const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildChatDeps, buildChatHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildChatHandlers(buildChatDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {any} ctx @param {string} event */
async function handlerFor(ctx, event) {
  const { chatEventHandlers } = await import('./adapters/events/consumers.js');
  return chatEventHandlers((await handlersOf(ctx)).consumers).get(event);
}

export default defineModule({
  name: 'chat',
  version: 1,
  dependsOn: ['identity', 'profiles', 'safety', 'matching'],
  api: async (/** @type {any} */ ctx) => createChatApi(await handlersOf(ctx)),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  contribute: {
    'safety.reportEvidence': async (/** @type {any} */ ctx) =>
      (await handlersOf(ctx)).reportEvidence,
  },
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { chatRoutes } = await import('./adapters/http/routes.js');
      return chatRoutes(await handlersOf(ctx));
    },
  },
  socket: {
    handlers: async (/** @type {any} */ ctx) => {
      const { chatSocketHandlers } = await import('./adapters/socket/handlers.js');
      return chatSocketHandlers(await handlersOf(ctx));
    },
  },
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).gamePanels,
  },
  subscribe: {
    'match.created.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'match.created.v1'),
    'match.unmatched.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'match.unmatched.v1'),
    'user.blocked.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.blocked.v1'),
    'user.deleted.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.deleted.v1'),
    'report.content_disabled.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'report.content_disabled.v1'),
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      // Phase 22: lapse invites and end idle games (every 5 minutes), and the weekly-capped nudges.
      'chat.gamesSweep': async (/** @type {any} */ ctx) => {
        const { sweepGames } = await handlersOf(ctx);
        return () => sweepGames();
      },
      'chat.gameNudges': async (/** @type {any} */ ctx) => {
        const { gameNudges } = await handlersOf(ctx);
        return () => gameNudges();
      },
      'chat.retentionTick': async (/** @type {any} */ ctx) => {
        const { purgeClosed } = await handlersOf(ctx);
        return () => purgeClosed();
      },
    },
  },
  schedules: [
    { id: 'chat.retention-tick', cron: '31 3 * * *', job: 'chat.retentionTick' },
    // Phase 33, Stage 7: lapses idle games; waits while nobody is online (runs again within
    // 5 minutes of anyone coming back). Not tied to the flag, so old games still end.
    { id: 'chat.games-sweep', cron: '*/5 * * * *', job: 'chat.gamesSweep', quiet: 'skip' },
    // Phase 33, Stage 7: no nudges to send while nudges are off.
    {
      id: 'chat.game-nudges',
      cron: '17 * * * *',
      job: 'chat.gameNudges',
      flag: 'chat.games.nudges',
    },
  ],
  migrations: new URL('./migrations', import.meta.url),
});
