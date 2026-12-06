// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createRadarApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildRadarDeps, buildRadarHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildRadarHandlers(buildRadarDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {(c: any) => (payload: any, context: any) => Promise<void>} pick */
const consumer = (pick) => async (/** @type {any} */ ctx) => {
  const handler = pick((await handlersOf(ctx)).consumers);
  return (/** @type {any} */ payload, /** @type {any} */ context) => handler(payload, context);
};

/**
 * Phase 18: Vouch Radar (ADRs 0064 to 0071), an opt-in, mutual, location-based discovery shown
 * only as distance bands. Live positions are grid-cell centres in Redis; Postgres holds only the
 * person's visibility choice and keyed hashes of their private zones. It depends on identity
 * (consent, accounts), profiles (the campus cluster, through a view) and safety (restrictions).
 */
export default defineModule({
  name: 'radar',
  version: 1,
  dependsOn: ['identity', 'profiles', 'safety', 'discovery', 'matching'],
  api: async (/** @type {any} */ ctx) => createRadarApi(await handlersOf(ctx)),
  // The user's own Radar settings and how many private places they marked (never positions).
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { radarRoutes } = await import('./adapters/http/routes.js');
      return radarRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'user.radar_consent_withdrawn.v1': consumer((c) => c.onConsentWithdrawn),
    'feature.restricted.v1': consumer((c) => c.onFeatureRestricted),
    'user.banned.v1': consumer((c) => c.onUserGoneQuiet),
    'user.erasure_deferred.v1': consumer((c) => c.onUserGoneQuiet),
    'user.deleted.v1': consumer((c) => c.onUserDeleted),
  },
  jobs: {
    queue: 'fast',
    handlers: {
      'radar.sweep': async (/** @type {any} */ ctx) => {
        const { sweep } = await handlersOf(ctx);
        return () => sweep();
      },
    },
  },
  schedules: [{ id: 'radar.sweep', cron: '* * * * *', job: 'radar.sweep' }],
  migrations: new URL('./migrations', import.meta.url),
});
