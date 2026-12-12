// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createClubsApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildClubsDeps, buildClubsHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildClubsHandlers(buildClubsDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {(c: any) => (payload: any, context: any) => Promise<void>} pick */
const consumer = (pick) => async (/** @type {any} */ ctx) => {
  const handler = pick((await handlersOf(ctx)).consumers);
  return (/** @type {any} */ payload, /** @type {any} */ context) => handler(payload, context);
};

/**
 * Phase 15B: the club feed (ADRs 0043–0046). Clubs, club access (requests and grants), posts,
 * saves, mutes and pins. It depends on identity, media and safety (whose report pipelines it
 * extends); safety reaches it only through those
 * pipelines and admin through its API, so there is no cycle (ADR 0024).
 */
export default defineModule({
  name: 'clubs',
  version: 1,
  // safety: clubs adds steps to the report pipelines safety defines (ADR 0041); safety never
  // depends on clubs.
  dependsOn: ['identity', 'media', 'profiles', 'safety', 'gossip', 'events'],
  api: async (/** @type {any} */ ctx) => createClubsApi(await handlersOf(ctx)),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  contribute: {
    'safety.contentEvidence': async (/** @type {any} */ ctx) =>
      (await handlersOf(ctx)).contentEvidenceStep,
    'safety.contentAction': async (/** @type {any} */ ctx) =>
      (await handlersOf(ctx)).contentActionStep,
  },
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { clubsRoutes } = await import('./adapters/http/routes.js');
      return clubsRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'user.banned.v1': consumer((c) => c.onUserBanned),
    'user.deleted.v1': consumer((c) => c.onUserGone),
    'user.erasure_deferred.v1': consumer((c) => c.onErasureDeferred),
    'user.graduation_changed.v1': consumer((c) => c.onGraduationChanged),
    'photo.approved.v1': consumer((c) => (p, ctx) => c.onClubImage(p, 'approved', ctx)),
    'photo.rejected.v1': consumer((c) => (p, ctx) => c.onClubImage(p, 'rejected', ctx)),
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'clubs.tick': async (/** @type {any} */ ctx) => {
        const { tick } = await handlersOf(ctx);
        return () => tick();
      },
    },
  },
  schedules: [{ id: 'clubs.tick', cron: '31 3 * * *', job: 'clubs.tick' }],
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).clubsPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
