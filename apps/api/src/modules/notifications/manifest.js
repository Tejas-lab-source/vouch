// @ts-check
import { defineModule } from '../../platform/registry.js';
import { createNotificationsApi } from './api.js';
import { V1_TEMPLATES } from './domain/templates.js';

const byContext = new WeakMap();

/** @param {any} ctx */
async function handlersOf(ctx) {
  if (!byContext.has(ctx)) {
    const { buildNotificationDeps, buildNotificationHandlers } =
      await import('./adapters/wiring.js');
    byContext.set(ctx, buildNotificationHandlers(buildNotificationDeps(ctx)));
  }
  return byContext.get(ctx);
}

/** @param {(c: any) => (payload: any, context: any) => Promise<void>} pick */
const consumer = (pick) => async (/** @type {any} */ ctx) => {
  const handler = pick((await handlersOf(ctx)).consumers);
  return (/** @type {any} */ payload, /** @type {any} */ context) => handler(payload, context);
};

export default defineModule({
  name: 'notifications',
  version: 1,
  dependsOn: ['identity', 'chat', 'matching'],
  api: async (/** @type {any} */ ctx) => createNotificationsApi(await handlersOf(ctx)),
  exports: async (/** @type {any} */ ctx) => (await handlersOf(ctx)).exportFor,
  templates: Object.fromEntries(V1_TEMPLATES.map((t) => [t.name, async () => t])),
  http: {
    routes: async (/** @type {any} */ ctx) => {
      const { notificationRoutes } = await import('./adapters/http/routes.js');
      return notificationRoutes(await handlersOf(ctx));
    },
  },
  subscribe: {
    'match.created.v1': consumer((c) => c.onMatchCreated),
    'message.created.v1': consumer((c) => c.onMessageCreated),
    // Phase 29 (ADR 0136): "Someone liked you on Vouch", once per liker and target.
    'radar.like_received.v1': consumer((c) => c.onRadarLikeReceived),
    // Phase 34: "Someone waved at you on Vouch" (Free now).
    'freenow.wave_received.v1': consumer((c) => c.onFreeNowWave),
    // Phase 22: the single, optional push for a game suggestion.
    'chat.game_nudge.v1': consumer((c) => c.onGameNudge),
    'user.blocked.v1': consumer((c) => c.onUserBlocked),
    'report.created.v1': consumer((c) => c.onReportCreated),
    'user.deleted.v1': consumer((c) => c.onUserDeleted),
    'user.signed_in.v1': consumer((c) => c.onUserSignedIn),
    'user.graduation_changed.v1': consumer((c) => c.onGraduationChanged),
    'user.warned.v1': consumer((c) => c.onUserWarned),
    'profile.privacy_changed.v1': consumer((c) => c.onProfilePrivacyChanged),
    'verification.requested.v1': consumer((c) => c.onVerificationRequested),
    'report.sla_alert.v1': consumer((c) => c.onReportSlaAlert),
    // Phase 19 (ADR 0075): an urgent staff email for a blocked threat (post id only).
    'gossip.threat_blocked.v1': consumer((c) => c.onGossipThreat),
    // Phase 15B: the student's own club access and post outcomes.
    'club.access_decided.v1': consumer(
      (c) => (/** @type {any} */ p, /** @type {any} */ ctx) =>
        c.onClubNotice(
          'club.access_decided',
          p.userId,
          { decision: p.decision, clubName: p.clubName, requestId: p.requestId },
          `club-access:${p.requestId}`,
          ctx,
        ),
    ),
    'club.grant_expiring.v1': consumer(
      (c) => (/** @type {any} */ p, /** @type {any} */ ctx) =>
        c.onClubNotice(
          'club.grant_expiring',
          p.userId,
          { clubName: p.clubName },
          `club-grant-expiring:${p.grantId}`,
          ctx,
        ),
    ),
    'club.post_moderated.v1': consumer(
      (c) => (/** @type {any} */ p, /** @type {any} */ ctx) =>
        c.onClubNotice(
          'club.post_moderated',
          p.posterUserId,
          { outcome: p.outcome, postId: p.postId },
          `club-post:${p.postId}:${p.outcome}:${p.at}`,
          ctx,
        ),
    ),
    // Phase 26: handover outcomes (both members) and new posts for followers with the bell on.
    'club.handover_decided.v1': consumer(
      (c) => async (/** @type {any} */ p, /** @type {any} */ ctx) => {
        for (const userId of [p.fromUserId, p.toUserId]) {
          await c.onClubNotice(
            'club.handover_decided',
            userId,
            { decision: p.decision, clubName: p.clubName, handoverId: p.handoverId },
            `club-handover:${p.handoverId}:${userId}`,
            ctx,
          );
        }
      },
    ),
    'club.post_notified.v1': consumer(
      (c) => async (/** @type {any} */ p, /** @type {any} */ ctx) => {
        for (const userId of p.userIds) {
          await c.onClubNotice(
            'club.new_post',
            userId,
            { clubName: p.clubName, postId: p.postId },
            `club-new-post:${p.postId}:${userId}`,
            ctx,
          );
        }
      },
    ),
  },
  jobs: {
    queue: 'external',
    handlers: {
      'notifications.sendPush': async (/** @type {any} */ ctx) => {
        const { send } = await handlersOf(ctx);
        return (/** @type {any} */ job) => send(job.data);
      },
      'notifications.checkReceipts': async (/** @type {any} */ ctx) => {
        const { checkReceipts } = await handlersOf(ctx);
        return (/** @type {any} */ job) => checkReceipts(job.data);
      },
      'notifications.likesDigest': async (/** @type {any} */ ctx) => {
        const { likesDigest } = await handlersOf(ctx);
        return () => likesDigest();
      },
      'notifications.retentionTick': async (/** @type {any} */ ctx) => {
        const { retention } = await handlersOf(ctx);
        return () => retention();
      },
    },
  },
  schedules: [
    // 18:23 IST (12:53 UTC): an evening digest, away from quiet hours.
    { id: 'notifications.likes-digest', cron: '53 12 * * *', job: 'notifications.likesDigest' },
    { id: 'notifications.retention-tick', cron: '13 4 * * *', job: 'notifications.retentionTick' },
  ],
  migrations: new URL('./migrations', import.meta.url),
});
