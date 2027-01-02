// @ts-check

/**
 * Notifications' event consumers. They only decide and queue; sending happens in
 * `notifications.sendPush`.
 * @param {import('../ports.js').NotificationDeps & ReturnType<typeof import('./push.js').makePush>} deps
 */
export function makeNotificationConsumers(deps) {
  const { queue, cancelBetween, chat, redis, settings, email, storesFor, logger } = deps;
  /**
   * Phase 30 (ADR 0141): club and Radar notices go to verified students only (the one server
   * rule), whatever produced them.
   * @param {string} userId
   */
  const studentOnly = async (userId) =>
    deps.studentStatus ? (await deps.studentStatus.of(userId)).studentVerified : true;

  return {
    /**
     * `match.created.v1`: one push to the user who liked first (the other just saw the match
     * on screen).
     * @param {{ matchId: string, firstLikerId: string, userLow: string, userHigh: string, source?: 'deck' | 'radar' | 'search' | 'free_now' }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onMatchCreated(payload, { tx }) {
      const other = payload.firstLikerId === payload.userLow ? payload.userHigh : payload.userLow;
      await queue(
        {
          userId: payload.firstLikerId,
          // Phase 18: a match that began on Radar says so, with no place or distance in it.
          // Phase 34: a Free now wave back says "Someone waved back at you on Vouch".
          template:
            payload.source === 'radar'
              ? 'match.radar'
              : payload.source === 'free_now'
                ? 'match.free_now'
                : 'match.new',
          params: { matchId: payload.matchId },
          dedupeKey: `match:${payload.matchId}`,
          from: other,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `radar.like_received.v1` (Phase 29, ADR 0136): one generic push to the person liked, at
     * most once per liker and target (the delivery log's dedupe key), with the likes preference
     * and quiet hours. A later block cancels anything still queued (`onUserBlocked`).
     * @param {{ likerId: string, targetId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onRadarLikeReceived(payload, { tx }) {
      if (!(await studentOnly(payload.targetId))) return;
      await queue(
        {
          userId: payload.targetId,
          template: 'radar.like',
          params: {},
          dedupeKey: `radar-like:${payload.likerId}:${payload.targetId}`,
          from: payload.likerId,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `freenow.wave_received.v1` (Phase 34): one generic push to the person waved at, at most
     * once per sender and target per day (dedupe key), with the matches preference and quiet
     * hours. No activity, place or time. A later block cancels anything still queued.
     * @param {{ senderId: string, targetId: string, wavedAt: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onFreeNowWave(payload, { tx }) {
      await queue(
        {
          userId: payload.targetId,
          template: 'free_now.wave',
          params: {},
          dedupeKey: `free-now-wave:${payload.senderId}:${payload.targetId}:${payload.wavedAt.slice(0, 10)}`,
          from: payload.senderId,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `message.created.v1` (emitted when the recipient was offline): pushes if they are still
     * offline, at most once per conversation per `PUSH_MESSAGE_BATCH_SECONDS` (30 s) — later
     * messages in the window are logged as suppressed.
     * @param {{ conversationId: string, seq: number, senderId: string, recipientId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onMessageCreated(payload, { tx }) {
      if (await chat.isActiveRecently(payload.recipientId)) return;
      const windowKey = `notifications:batch:${payload.recipientId}:${payload.conversationId}`;
      const first = await redis.set(windowKey, '1', 'EX', settings.messageBatchSeconds, 'NX');
      await queue(
        {
          userId: payload.recipientId,
          template: 'message.new',
          params: { conversationId: payload.conversationId },
          dedupeKey: `message:${payload.conversationId}:${payload.seq}`,
          from: payload.senderId,
          batched: first !== 'OK',
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `chat.game_nudge.v1` (Phase 22, ADR 0101): one push for the one suggestion card, if the
     * person is not in the app. Preferences and quiet hours apply in `queue`; the id of the
     * conversation is all it carries.
     * @param {{ conversationId: string, recipientId: string, at: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onGameNudge(payload, { tx }) {
      if (await chat.isActiveRecently(payload.recipientId)) return;
      await queue(
        {
          userId: payload.recipientId,
          template: 'game.nudge',
          params: { conversationId: payload.conversationId },
          dedupeKey: `game-nudge:${payload.conversationId}:${payload.at}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `user.blocked.v1`: nothing still queued may reach either person from the other.
     * @param {{ blockerId: string, blockedId: string }} payload
     */
    async onUserBlocked({ blockerId, blockedId }) {
      await cancelBetween(blockerId, blockedId);
    },

    /**
     * `report.created.v1`: emails staff (ids and reason only) when ADMIN_ALERT_EMAIL is set.
     * A failed email is logged, not retried forever: the queue itself is the source of truth.
     * @param {{ reportId: string, reason: string, context: string }} payload
     */
    async onReportCreated(payload) {
      if (!settings.alertEmail) return;
      await email
        .send({
          to: settings.alertEmail,
          subject: `New report (${payload.reason})`,
          text: `A ${payload.context} report (${payload.reason}) is waiting in the moderation queue. Report id: ${payload.reportId}.`,
        })
        .catch((err) =>
          logger.error({ err, reportId: payload.reportId }, 'report alert email failed'),
        );
    },

    /**
     * `user.signed_in.v1` (Phase 15A): a sign-in on a new device pushes a security notice to
     * the account's devices. Identity emails the "this wasn't me" link itself.
     * @param {{ userId: string, deviceId: string, newDevice: boolean }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onUserSignedIn(payload, { tx }) {
      if (!payload.newDevice || !settings.loginAlerts) return;
      await queue(
        {
          userId: payload.userId,
          template: 'security.new_sign_in',
          params: {},
          dedupeKey: `sign-in:${payload.deviceId}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `user.graduation_changed.v1` (Phase 15A): a reminder when re-verification is due soon,
     * and when the profile was paused for it. One per state change.
     * @param {{ userId: string, status: 'ok' | 'due_soon' | 'lapsed', changedAt: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onGraduationChanged(payload, { tx }) {
      if (payload.status === 'ok') return;
      await queue(
        {
          userId: payload.userId,
          template: 'graduation.reminder',
          params: { status: payload.status },
          dedupeKey: `graduation:${payload.userId}:${payload.status}:${payload.changedAt.slice(0, 10)}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `user.warned.v1` (Phase 15A): one push per warning; the text is read in the app.
     * @param {{ userId: string, warningId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onUserWarned(payload, { tx }) {
      await queue(
        {
          userId: payload.userId,
          template: 'safety.warning',
          params: {},
          dedupeKey: `warning:${payload.warningId}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `profile.privacy_changed.v1` (Phase 20): tell the owner when a private profile was hidden
     * for want of an eligible cover photo. The push carries no photo or field data.
     * @param {{ userId: string, change: string[], changedAt: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onProfilePrivacyChanged(payload, { tx }) {
      if (!payload.change.includes('cover_missing')) return;
      await queue(
        {
          userId: payload.userId,
          template: 'profile.cover_missing',
          params: {},
          dedupeKey: `cover-missing:${payload.userId}:${payload.changedAt.slice(0, 10)}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * `verification.requested.v1` (Phase 15A): a push when a moderator opens the request.
     * @param {{ userId: string, requestId: string, status: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onVerificationRequested(payload, { tx }) {
      if (payload.status !== 'open') return;
      await queue(
        {
          userId: payload.userId,
          template: 'verification.request',
          params: {},
          dedupeKey: `verification-request:${payload.requestId}`,
        },
        { stores: storesFor(tx) },
      );
    },

    /**
     * Phase 15B (ADR 0043): a push to the student about their own club access request, renewal
     * or post. Nobody else is told.
     * @param {'club.access_decided' | 'club.grant_expiring' | 'club.post_moderated' | 'club.handover_decided' | 'club.new_post'} template
     * @param {string} userId @param {Record<string, string>} params @param {string} dedupeKey
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onClubNotice(template, userId, params, dedupeKey, { tx }) {
      if (!(await studentOnly(userId))) return;
      await queue({ userId, template, params, dedupeKey }, { stores: storesFor(tx) });
    },

    /**
     * `report.sla_alert.v1` (Phase 15A, ADR 0033): emails the staff alert address. Ids,
     * category and hours only. Without ADMIN_ALERT_EMAIL the alert is logged (and the Grafana
     * alert on open NCII cases still fires).
     * @param {{ reportId: string, priority: string, category: string, hoursOpen: number }} payload
     */
    async onReportSlaAlert(payload) {
      const subject = `[${payload.priority.toUpperCase()}] report open ${payload.hoursOpen} h (${payload.category})`;
      if (!settings.alertEmail) {
        logger.warn({ reportId: payload.reportId, priority: payload.priority }, subject);
        return;
      }
      await email
        .send({
          to: settings.alertEmail,
          subject,
          text: `A ${payload.priority} case (${payload.category}) has been open for ${payload.hoursOpen} h. Report id: ${payload.reportId}.`,
        })
        .catch((err) =>
          logger.error({ err, reportId: payload.reportId }, 'SLA alert email failed'),
        );
    },

    /**
     * `gossip.threat_blocked.v1` (Phase 19, ADR 0075): an URGENT alert to the staff address. The
     * post id and nothing else: no text, no author. Without ADMIN_ALERT_EMAIL it is logged (the
     * Grafana alert on the urgent queue still fires).
     * @param {{ postId: string }} payload
     */
    async onGossipThreat(payload) {
      const subject = '[URGENT] Gossip post blocked for a threat';
      if (!settings.alertEmail) {
        logger.warn({ postId: payload.postId }, subject);
        return;
      }
      await email
        .send({
          to: settings.alertEmail,
          subject,
          text: `A Gossip post that threatens violence was blocked and is under a legal hold in the urgent queue of the admin app. Post id: ${payload.postId}.`,
        })
        .catch((err) =>
          logger.error({ err: err?.name, postId: payload.postId }, 'Gossip threat alert failed'),
        );
    },

    /**
     * `user.deleted.v1`: preferences and the delivery log go.
     * @param {{ userId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    async onUserDeleted({ userId }, { tx }) {
      await storesFor(tx).erasure.eraseUser(userId);
    },
  };
}
