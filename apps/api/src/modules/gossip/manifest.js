// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createGossipApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildGossipDeps, buildGossipHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildGossipHandlers(buildGossipDeps(ctx)));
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
 * Phase 19: Gossip (ADRs 0072 to 0078), anonymous campus posts by verified students. A post is
 * checked by the identity filter, the blocklist and a text-moderation provider before anyone can
 * see it, and anything that cannot be checked is held for staff (fail closed). The author is
 * stored but returned by no user-facing path. It depends on identity (accounts, consent) and
 * safety (restrictions, blocks, bans, reporter weights); clubs and admin depend on it.
 */
export default defineModule({
  name: 'gossip',
  version: 1,
  dependsOn: ['identity', 'safety'],
  api: async (/** @type {any} */ ctx) => createGossipApi(await handlersOf(ctx)),
  // The person's own posts and settings (DPDP export). Never anyone else's data.
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { gossipRoutes } = await import('./adapters/http/routes.js');
      return gossipRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'feature.restricted.v1': consumer((c) => c.onFeatureRestricted),
    'feature.restriction_lifted.v1': consumer((c) => c.onRestrictionLifted),
    'user.banned.v1': consumer((c) => c.onUserGoneQuiet),
    'user.erasure_deferred.v1': consumer((c) => c.onUserGoneQuiet),
    'user.unbanned.v1': consumer((c) => c.onUserUnbanned),
    'user.gossip_consent_withdrawn.v1': consumer((c) => c.onUserErased),
    'user.deleted.v1': consumer((c) => c.onUserErased),
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'gossip.moderate': job((h) => h.moderate),
      'gossip.rescan': job((h) => h.rescan),
      'gossip.tick': job((h) => () => h.tick()),
      'gossip.nightly': job((h) => () => h.nightly()),
    },
  },
  schedules: [
    { id: 'gossip.tick', cron: '*/10 * * * *', job: 'gossip.tick' },
    { id: 'gossip.nightly', cron: '17 3 * * *', job: 'gossip.nightly' },
  ],
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).gossipPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
