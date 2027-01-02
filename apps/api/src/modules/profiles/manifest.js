// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createProfilesApi } from './api.js';

/** One set of handlers per boot (the registry passes the same context to every hook). */
const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildProfilesDeps, buildProfilesHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildProfilesHandlers(buildProfilesDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {any} ctx @param {'photoVisibility' | 'tick' | 'nightly' | 'collegeClusters' | 'simpleRecheck'} name */
async function jobOf(ctx, name) {
  const jobs = (await handlersOf(ctx)).jobs;
  const run = new Map(Object.entries(jobs)).get(name);
  return (/** @type {any} */ queued) => run(queued.data, queued);
}

/** @param {any} ctx @param {string} event */
async function handlerFor(ctx, event) {
  const { profileEventHandlers } = await import('./adapters/events/consumers.js');
  return new Map(Object.entries(profileEventHandlers((await handlersOf(ctx)).consumers))).get(
    event,
  );
}

export default defineModule({
  name: 'profiles',
  version: 1,
  dependsOn: ['identity', 'media'],
  api: async (/** @type {any} */ ctx) => createProfilesApi((await handlersOf(ctx)).queries),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).queries.exportFor,
  // Phase 16 (ADR 0050): the first real section type, and its card step.
  sections: {
    prompts: async () => (await import('./application/prompts.js')).promptsSection(),
  },
  // Phase 20 (ADR 0082): photo moves, the safety net and the nightly consistency check.
  jobs: {
    queue: 'bulk',
    handlers: {
      'profiles.photoVisibility': (/** @type {any} */ ctx) => jobOf(ctx, 'photoVisibility'),
      'profiles.privacyTick': (/** @type {any} */ ctx) => jobOf(ctx, 'tick'),
      'profiles.privacyNightly': (/** @type {any} */ ctx) => jobOf(ctx, 'nightly'),
      'profiles.collegeClusters': (/** @type {any} */ ctx) => jobOf(ctx, 'collegeClusters'),
      'profiles.simpleRecheck': (/** @type {any} */ ctx) => jobOf(ctx, 'simpleRecheck'),
    },
  },
  schedules: [
    { id: 'profiles.privacyTick', cron: '*/5 * * * *', job: 'profiles.privacyTick' },
    { id: 'profiles.privacyNightly', cron: '41 3 * * *', job: 'profiles.privacyNightly' },
    // Phase 24 (D15): a college moved cluster; its students follow within minutes.
    // Phase 33, Stage 7: skipped while clusters are off, or nobody is online (no profile changes).
    {
      id: 'profiles.collegeClusters',
      cron: '*/10 * * * *',
      job: 'profiles.collegeClusters',
      flag: 'discovery.clusters.v1',
      quiet: 'skip',
    },
    // Phase 33: waiting profiles re-checked against the simple rules; no work while the flag is off.
    { id: 'profiles.simpleRecheck', cron: '17 * * * *', job: 'profiles.simpleRecheck' },
  ],
  contribute: {
    'profiles.cardFields': async () => (await import('./application/prompts.js')).promptsCardStep(),
  },
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { profilesRoutes } = await import('./adapters/http/routes.js');
      return profilesRoutes((await handlersOf(ctx)).useCases);
    },
  },
  subscribe: {
    'user.created.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.created.v1'),
    'user.deleted.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'user.deleted.v1'),
    'user.graduation_changed.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'user.graduation_changed.v1'),
    'user.biometric_withdrawn.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'user.biometric_withdrawn.v1'),
    'verification.decided.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'verification.decided.v1'),
    'verification.face_passed.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'verification.face_passed.v1'),
    'verification.student_confirmed.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'verification.student_confirmed.v1'),
    'user.erasure_deferred.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'user.erasure_deferred.v1'),
    'profile.privacy_changed.v1': (/** @type {any} */ ctx) =>
      handlerFor(ctx, 'profile.privacy_changed.v1'),
    'swipe.recorded.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'swipe.recorded.v1'),
    'match.created.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'match.created.v1'),
    'photo.uploaded.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'photo.uploaded.v1'),
    'photo.approved.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'photo.approved.v1'),
    'photo.rejected.v1': (/** @type {any} */ ctx) => handlerFor(ctx, 'photo.rejected.v1'),
  },
  migrations: new URL('./migrations', import.meta.url),
});
