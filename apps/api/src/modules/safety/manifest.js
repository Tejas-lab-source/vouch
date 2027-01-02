// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createSafetyApi } from './api.js';

const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildSafetyDeps, buildSafetyHandlers } = await import('./adapters/wiring.js');
    byContext.set(ctx, buildSafetyHandlers(buildSafetyDeps(ctx)));
  }
  return byContext.get(ctx);
}

export default defineModule({
  name: 'safety',
  version: 1,
  dependsOn: ['identity', 'media', 'profiles'],
  api: async (/** @type {any} */ ctx) => createSafetyApi(await handlersOf(ctx)),
  // Phase 14: the user's own blocks, filed reports and verification status (DPDP access).
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  contribute: {
    'safety.contentChecks': async (/** @type {any} */ ctx) => (await handlersOf(ctx)).contentStep,
    // Phase 20 (ADR 0081): is a profile photo the account's own verified face?
    'profiles.coverFaceCheck': async (/** @type {any} */ ctx) => (await handlersOf(ctx)).coverStep,
  },
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { safetyRoutes } = await import('./adapters/http/routes.js');
      return safetyRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'photo.rejected.v1': async (/** @type {any} */ ctx) => {
      const { onPhotoRejected } = await handlersOf(ctx);
      const { createSafetyStores } = await import('./adapters/pg/stores.js');
      return (/** @type {any} */ payload, /** @type {any} */ { tx, emit }) =>
        onPhotoRejected(payload, createSafetyStores(tx), emit);
    },
    'user.deleted.v1': async (/** @type {any} */ ctx) => (await handlersOf(ctx)).eraseUser,
    // Phase 15A (ADR 0034): a chat-scanning match becomes a flag (and, if priority, a report).
    'message.flagged.v1': async (/** @type {any} */ ctx) => {
      const { onMessageFlagged } = await handlersOf(ctx);
      return (/** @type {any} */ payload, /** @type {any} */ context) =>
        onMessageFlagged(payload, context);
    },
    // Phase 16 (ADR 0050): a scan-rule hit in a bio or prompt answer opens a review item.
    'profile.text_flagged.v1': async (/** @type {any} */ ctx) => {
      const { onProfileTextFlagged } = await handlersOf(ctx);
      return (/** @type {any} */ payload, /** @type {any} */ context) =>
        onProfileTextFlagged(payload, context);
    },
    // Phase 15A: a withdrawn biometric consent deletes the face data (ADR 0032).
    'user.biometric_withdrawn.v1': async (/** @type {any} */ ctx) => {
      const { onBiometricWithdrawn } = await handlersOf(ctx);
      return (/** @type {any} */ payload) => onBiometricWithdrawn(payload);
    },
    // Phase 18 (ADR 0071): repeated implausible Radar positions restrict Radar (queued for review).
    'radar.anomaly.v1': async (/** @type {any} */ ctx) => {
      const { onRadarAnomaly } = await handlersOf(ctx);
      return (/** @type {any} */ payload) => onRadarAnomaly(payload);
    },
    // Phase 21 (ADR 0092): repeated Search anomalies restrict Search (queued for review).
    'search.anomaly.v1': async (/** @type {any} */ ctx) => {
      const { onSearchAnomaly } = await handlersOf(ctx);
      return (/** @type {any} */ payload) => onSearchAnomaly(payload);
    },
    // Phase 15A: a lifted ban (or a won appeal) deletes the face templates kept for it.
    'user.unbanned.v1': async (/** @type {any} */ ctx) => {
      const { onUnbanned } = await handlersOf(ctx);
      return (/** @type {any} */ payload) => onUnbanned(payload);
    },
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'safety.slaTick': async (/** @type {any} */ ctx) => {
        const { slaTick } = await handlersOf(ctx);
        return () => slaTick();
      },
      // Phase 30 (owner fix 1): saves due face templates (retries) and sets the alert gauges.
      'safety.faceTemplateTick': async (/** @type {any} */ ctx) => {
        const { templateTick } = await handlersOf(ctx);
        return () => templateTick();
      },
      'safety.retentionTick': async (/** @type {any} */ ctx) => {
        const { retention, path2Retention, grievanceRetention } = await handlersOf(ctx);
        return async () => {
          await path2Retention();
          await grievanceRetention();
          return retention();
        };
      },
    },
  },
  schedules: [
    { id: 'safety.retention-tick', cron: '7 4 * * *', job: 'safety.retentionTick' },
    // Phase 15A (ADR 0033): SLA alerts, disable retries, request expiry.
    { id: 'safety.sla-tick', cron: '*/5 * * * *', job: 'safety.slaTick' },
    // Phase 33, Stage 7: while face sign-up is on this always runs. While it is off (no new
    // templates) it waits for someone to be online; retries then resume within a minute.
    {
      id: 'safety.face-template-tick',
      cron: '* * * * *',
      job: 'safety.faceTemplateTick',
      quiet: 'skip',
      quietUnless: 'auth.face_signup.v1',
    },
  ],
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).safetyPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
