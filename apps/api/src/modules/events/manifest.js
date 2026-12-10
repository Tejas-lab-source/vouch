// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createEventsApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildEventsDeps, buildEventsHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildEventsHandlers(buildEventsDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {(c: any) => (payload: any, context: any) => Promise<void>} pick */
const consumer = (pick) => async (/** @type {any} */ ctx) => {
  const handler = pick((await handlersOf(ctx)).consumers);
  return (/** @type {any} */ payload, /** @type {any} */ context) => handler(payload, context);
};

/**
 * Phase 23: Events (ADRs 0103 to 0112). Hosts, events, join requests, a sealed private address
 * revealed only to approved attendees near the start, ratings and safety. Every flag is off by
 * default; payments are never processed.
 */
export default defineModule({
  name: 'events',
  version: 1,
  dependsOn: ['identity', 'profiles', 'safety', 'gossip', 'notifications', 'media'],
  api: async (/** @type {any} */ ctx) => createEventsApi(await handlersOf(ctx)),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  contribute: {
    'safety.contentEvidence': async (/** @type {any} */ ctx) =>
      (await handlersOf(ctx)).contentEvidenceStep,
    'safety.contentAction': async (/** @type {any} */ ctx) =>
      (await handlersOf(ctx)).contentActionStep,
  },
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { eventsRoutes } = await import('./adapters/http/routes.js');
      return eventsRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'user.deleted.v1': consumer((c) => c.onUserDeleted),
    'feature.restricted.v1': consumer((c) => c.onFeatureRestricted),
    'feature.restriction_lifted.v1': consumer((c) => c.onFeatureLifted),
    // Event covers (follow-up): the media photo check's outcome, in the consumer's transaction.
    'photo.approved.v1': consumer((c) => (p, ctx) => c.onCover(p, 'approved', ctx)),
    'photo.rejected.v1': consumer((c) => (p, ctx) => c.onCover(p, 'rejected', ctx)),
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'events.tick': async (/** @type {any} */ ctx) => {
        const h = await handlersOf(ctx);
        return () => h.tick();
      },
    },
  },
  schedules: [{ id: 'events.tick', cron: '*/10 * * * *', job: 'events.tick' }],
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).eventsPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
