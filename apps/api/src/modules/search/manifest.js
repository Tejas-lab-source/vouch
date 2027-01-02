// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createSearchApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildSearchDeps, buildSearchHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildSearchHandlers(buildSearchDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {(c: any) => (payload: any, context: any) => Promise<void>} pick */
const consumer = (pick) => async (/** @type {any} */ ctx) => {
  const handler = pick((await handlersOf(ctx)).consumers);
  return (/** @type {any} */ payload, /** @type {any} */ context) => handler(payload, context);
};

/** @param {(h: any) => (payload: any, job: any) => Promise<unknown>} pick */
const job = (pick) => async (/** @type {any} */ ctx) => {
  const run = pick(await handlersOf(ctx));
  return (/** @type {any} */ queued) => run(queued.data, queued);
};

/**
 * Phase 21: People Search (ADRs 0087 to 0094). Opt-in discoverability, filters over what the
 * searcher may see, one like per person per week, no counts, no raw queries kept. It reads
 * profiles, discovery, matching and safety only through their published views and APIs.
 */
export default defineModule({
  name: 'search',
  version: 1,
  dependsOn: ['identity', 'profiles', 'discovery', 'matching', 'safety'],
  api: async (/** @type {any} */ ctx) => createSearchApi(await handlersOf(ctx)),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { searchRoutes } = await import('./adapters/http/routes.js');
      return searchRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'user.deleted.v1': consumer((c) => c.onUserDeleted),
    'match.created.v1': consumer((c) => c.onMatchCreated),
    'feature.restricted.v1': consumer((c) => c.onFeatureRestricted),
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'search.purgeActivity': job((h) => () => h.purgeActivity()),
      'search.tick': job((h) => () => h.tick()),
    },
  },
  schedules: [
    // Phase 33, Stage 7: gauges only; skipped while search is off or nobody is online.
    {
      id: 'search.tick',
      cron: '*/10 * * * *',
      job: 'search.tick',
      flag: 'search.v1',
      quiet: 'skip',
    },
    { id: 'search.purgeActivity', cron: '23 3 * * *', job: 'search.purgeActivity' },
  ],
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).searchPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
