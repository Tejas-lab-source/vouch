// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createIdentityApi } from './api.js';

/** One set of dependencies per boot (the registry passes the same context to every hook). */
const depsByContext = new WeakMap();

/** @param {any} ctx */
async function depsOf(ctx) {
  if (!depsByContext.has(ctx)) {
    const { buildIdentityDeps } = await import('./adapters/wiring.js');
    depsByContext.set(ctx, buildIdentityDeps(ctx));
  }
  return depsByContext.get(ctx);
}

/**
 * @param {any} ctx @param {'accessDecided' | 'grantExpiring' | 'postModerated'} kind
 */
async function clubNotice(ctx, kind) {
  const [{ makeClubNotices }, { createIdentityStores }] = await Promise.all([
    import('./application/club-notices.js'),
    import('./adapters/pg/stores.js'),
  ]);
  const notices = makeClubNotices(await depsOf(ctx));
  const send =
    kind === 'accessDecided'
      ? notices.accessDecided
      : kind === 'grantExpiring'
        ? notices.grantExpiring
        : notices.postModerated;
  return async (/** @type {any} */ payload, /** @type {any} */ context) =>
    send(payload, createIdentityStores(context.tx));
}

export default defineModule({
  name: 'identity',
  version: 1,
  dependsOn: [],
  api: async (/** @type {any} */ ctx) => createIdentityApi(await depsOf(ctx)),
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const [{ buildIdentityHandlers }, { identityRoutes }] = await Promise.all([
        import('./adapters/wiring.js'),
        import('./adapters/http/routes.js'),
      ]);
      return identityRoutes(buildIdentityHandlers(await depsOf(ctx)));
    },
  },
  subscribe: {
    // Phase 15B (ADR 0043): the student's own club access and post outcomes, by email.
    'club.access_decided.v1': async (/** @type {any} */ ctx) => clubNotice(ctx, 'accessDecided'),
    'club.grant_expiring.v1': async (/** @type {any} */ ctx) => clubNotice(ctx, 'grantExpiring'),
    'club.post_moderated.v1': async (/** @type {any} */ ctx) => clubNotice(ctx, 'postModerated'),
    'user.banned.v1': async (/** @type {any} */ ctx) => {
      const { onUserBanned } = await import('./adapters/events/on-user-banned.js');
      return onUserBanned({ clock: ctx.clock, revocations: (await depsOf(ctx)).revocations });
    },
    'user.unbanned.v1': async () => {
      const { onUserUnbanned } = await import('./adapters/events/on-user-banned.js');
      return onUserUnbanned();
    },
    // Phase 30 (ADR 0140): an automatic face pass activates the face account.
    'verification.face_passed.v1': async () => {
      const { onFacePassed } = await import('./adapters/events/on-user-banned.js');
      return onFacePassed();
    },
    'verification.student_confirmed.v1': async () => {
      const { onStudentConfirmed } = await import('./adapters/events/on-user-banned.js');
      return onStudentConfirmed();
    },
    'verification.decided.v1': async () => {
      const { onVerificationDecided } = await import('./adapters/events/on-user-banned.js');
      return onVerificationDecided();
    },
  },
  jobs: {
    queue: 'bulk',
    handlers: {
      'identity.retentionTick': async (/** @type {any} */ ctx) => {
        const { identityJobs } = await import('./adapters/jobs/retention.js');
        return identityJobs(ctx)['identity.retentionTick'];
      },
      'identity.graduationTick': async (/** @type {any} */ ctx) => {
        const { makeGraduation } = await import('./application/graduation.js');
        const graduation = makeGraduation(await depsOf(ctx));
        return async () => {
          // Up to 20 batches a night; anything left continues the next night.
          for (let i = 0; i < 20 && (await graduation.tick()) === 500; i += 1);
        };
      },
      'identity.retention': async (/** @type {any} */ ctx) => {
        const { identityJobs } = await import('./adapters/jobs/retention.js');
        return identityJobs(ctx)['identity.retention'];
      },
    },
  },
  schedules: [
    { id: 'identity.retention-tick', cron: '41 3 * * *', job: 'identity.retentionTick' },
    // 07:07 IST (01:37 UTC): graduation reminders and lapses (Phase 15A, ADR 0038).
    { id: 'identity.graduation-tick', cron: '37 1 * * *', job: 'identity.graduationTick' },
  ],
  // Phase 26: campus change requests.
  admin: {
    panels: async () => (await import('./adapters/admin/panels.js')).identityPanels,
  },
  migrations: new URL('./migrations', import.meta.url),
});
