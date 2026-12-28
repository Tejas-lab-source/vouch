// @ts-check
import { recordAudit } from '../../../platform/uow.js';
import {
  reportCreated,
  ServiceError,
  userBanned,
  userUnbanned,
  verificationDecided,
  verificationStudentConfirmed,
} from '@vouch/contracts';
import {
  ERASED_PUBLIC_ID,
  REPORT_ACTIONS,
  SYSTEM_ACTOR_ID,
  banActive,
  categoryOf,
  decodeCursor,
  encodeCursor,
  isRepeatOffence,
  legacyReason,
  priorityOf,
  shouldAutoHide,
  slaDueAt,
} from '../domain/reports.js';

export const REPORT_EVIDENCE = 'safety.reportEvidence';
/** SLA rules used when the cases flow is not wired (tests of the Phase 10 flow). */
const DEFAULT_SLA = {
  nciiActionHours: 2,
  nciiAlertHours: 1,
  priorityReviewHours: 24,
  priorityAlertHours: [12, 20],
};
const DAY_MS = 24 * 3600 * 1000;
const OFFENCE_WINDOW_MS = 30 * DAY_MS;
const SUBMISSION_TTL_S = 3600;
const EXTENSIONS = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

/**
 * @typedef {object} ModerationDeps
 * @property {import('../../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../../platform/uow.js').UnitOfWork<import('../ports.js').SafetyStores>} uow
 * @property {<T>(fn: (stores: import('../ports.js').SafetyStores) => Promise<T>) => Promise<T>} read
 * @property {any} identity  identity's public API
 * @property {any} profiles  profiles' public API
 * @property {any} media  media's public API
 * @property {{ collect: (name: string, input: unknown) => Promise<{ id: string, value: any }[]> }} pipelines
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} rateLimiter
 * @property {{ get: (key: string) => Promise<string | null>, set: (...args: any[]) => Promise<unknown> }} redis
 * @property {{ autohideReporters: number, autohideDays: number, reportsPerDay: number, rejectionsForReview: number, uploadMaxBytes: number }} settings
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {any} [path2Flow]  Phase 15A: the Path 2 steps (see application/path2.js).
 * @property {{ flow: any, settings: any }} [casesFlow]  Phase 15A: priority cases (application/cases.js).
 */

/**
 * Safety part 2 (Phase 10): reports with evidence snapshots and auto-hide, moderation actions,
 * bans, ID-card verification reviews, the photo review queue and repeat offences. User-facing
 * use cases are `report`, `createIdCardUploads` and `submitIdCard`; everything else is called by
 * the admin module, which checks the admin token and writes the audit log.
 * @param {ModerationDeps} deps
 */
export function makeModeration(deps) {
  const { useCase, uow, read, identity, profiles, media, pipelines, rateLimiter } = deps;
  const { redis, settings, clock, newId, logger } = deps;
  /** Phase 15A: the priority-case flow (application/cases.js), set by the wiring. */
  const cases = /** @type {{ flow: any, settings: any } | undefined} */ (deps.casesFlow);

  /** Public ids for internal ids; erased accounts get a fixed tombstone. @param {readonly string[]} ids */
  async function publicIdsOf(ids) {
    const unique = [...new Set(ids)].filter((id) => id !== SYSTEM_ACTOR_ID);
    const users = unique.length > 0 ? await identity.getUsersByIds(unique) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? ERASED_PUBLIC_ID;
  }

  /** @param {string} publicId */
  async function userByPublicId(publicId) {
    const [user] = await identity.getUsersByPublicIds([publicId]);
    if (!user || user.status === 'deleted') throw new ServiceError('NOT_FOUND');
    return user;
  }

  /** Evidence for a new report. @param {{ reporterId: string, targetId: string, context: 'profile' | 'chat' | 'radar' | 'event', conversationId: string | null }} input */
  async function evidenceFor(input) {
    const card = await profiles.getStaffCard(input.targetId);
    if (input.context !== 'chat') return { card, messages: [] };
    const results = await pipelines.collect(REPORT_EVIDENCE, input);
    // Fail closed: a chat report needs its messages (chat contributes the step).
    if (results.length === 0) throw new ServiceError('TEMPORARILY_UNAVAILABLE');
    if (results.some((r) => r.value.refuse)) throw new ServiceError('NOT_A_MEMBER');
    return { card, messages: results.flatMap((r) => r.value.messages).slice(-20) };
  }

  /**
   * Files a report in the moderation queue and, after commit, hides the target's profile when
   * enough distinct people reported it recently.
   * @param {{ reporterId: string, targetId: string, context: 'profile' | 'chat' | 'radar' | 'event', reason: string, note: string | null, evidence: any, photosAreMine?: boolean, photoIds?: string[], messageSeqs?: number[], conversationId?: string | null, via?: 'app' | 'public_form' | 'chat_scan' }} report
   */
  async function fileReport(report) {
    const id = newId();
    const now = clock.now();
    // Phase 15A (ADR 0033): the precise category, its priority and deadline.
    const category = categoryOf(report.reason, { photosAreMine: report.photosAreMine });
    const priority = priorityOf(category);
    const row = {
      id,
      ...report,
      reason: legacyReason(category),
      category,
      priority,
      via: report.via ?? 'app',
      slaDueAt: slaDueAt(priority, now, cases?.settings.sla ?? DEFAULT_SLA),
      createdAt: now,
    };
    await uow.run(async ({ stores, emit }) => {
      await stores.reports.insert(row);
      await emit(reportCreated, {
        reportId: id,
        reporterId: report.reporterId,
        targetId: report.targetId,
        context: report.context,
        reason: row.reason,
        category,
        priority,
        createdAt: now.toISOString(),
      });
    });
    // "Disable first" for NCII, a hide for a suspected minor, the burst detector.
    const followUp = cases ? await cases.flow.afterFiled(row) : { allowAutoHide: true };
    // Phase 18: a Radar report counts toward the Radar restriction, never toward hiding the
    // profile (that is for reports about the profile).
    if (report.context === 'radar') {
      await /** @type {any} */ (deps).radarReports?.afterRadarReport(
        { id, targetId: report.targetId },
        followUp,
      );
      return id;
    }
    // Phase 23 (ADR 0110): a report about a host or attendee at an event is reviewed on its own;
    // it never hides the profile (hosts are paused through the `events_host` restriction).
    if (report.context === 'event') return id;
    if (!followUp.allowAutoHide) return id;
    const since = new Date(now.getTime() - settings.autohideDays * DAY_MS);
    const recent = await read((stores) => stores.cases.recentAgainst(report.targetId, since));
    // Only eligible reporters count (accounts old enough, not rate-limited for false reports).
    const reporters = followUp.eligible
      ? (await followUp.eligible(recent.map((/** @type {any} */ r) => r.reporterId))).length
      : await read((stores) =>
          stores.reports.distinctReportersSince(report.targetId, since, SYSTEM_ACTOR_ID),
        );
    if (shouldAutoHide(reporters, settings.autohideReporters)) {
      await profiles.hide(report.targetId).catch((/** @type {unknown} */ err) => {
        logger.error({ err, reportId: id }, 'auto-hide failed');
      });
    }
    return id;
  }

  const report = useCase(
    'safety.report',
    /** @param {{ targetId: string, context: 'profile' | 'chat' | 'radar' | 'event', reason: string, conversationId?: string, note?: string, photoIndexes?: number[], messageSeqs?: number[], photosAreMine?: boolean }} input */
    async (input, ctx) => {
      const reporterId = /** @type {string} */ (ctx.actor?.userId);
      await identity.assertActive(reporterId);
      await rateLimiter.hit([
        {
          key: `safety:reports:${reporterId}`,
          // Phase 15A: a reporter rate-limited for false reports may file one a day.
          max: cases ? await cases.flow.reportsPerDayFor(reporterId) : settings.reportsPerDay,
          windowMs: DAY_MS,
        },
      ]);
      const target = await userByPublicId(input.targetId);
      if (target.id === reporterId) {
        throw new ServiceError('VALIDATION_FAILED', { message: 'You cannot report yourself.' });
      }
      const { card, messages } = await evidenceFor({
        reporterId,
        targetId: target.id,
        context: input.context,
        conversationId: input.conversationId ?? null,
      });
      const reportId = await fileReport({
        reporterId,
        targetId: target.id,
        context: input.context,
        reason: input.reason,
        note: input.note ?? null,
        evidence: { card, messages, note: input.note ?? null },
        photosAreMine: input.photosAreMine ?? false,
        photoIds:
          (input.photoIndexes?.length ?? 0) > 0
            ? await profiles.photoIdsAt(target.id, input.photoIndexes ?? [])
            : [],
        messageSeqs: input.context === 'chat' ? (input.messageSeqs ?? []) : [],
        conversationId: input.conversationId ?? null,
      });
      return { reportId, status: /** @type {const} */ ('open') };
    },
    { idempotent: true },
  );

  /** @param {any} row @param {(id: string) => string} pub */
  const summary = (row, pub) => ({
    reportId: row.id,
    status: row.status,
    context: row.context,
    reason: row.reason,
    reporterId: pub(row.reporterId),
    targetId: pub(row.targetId),
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    // Phase 15A (ADR 0033)
    category: row.category ?? row.reason,
    priority: row.priority ?? 'standard',
    slaDueAt: row.slaDueAt?.toISOString() ?? null,
    contentDisabledAt: row.contentDisabledAt?.toISOString() ?? null,
    restoredAt: row.restoredAt?.toISOString() ?? null,
    via: row.via ?? 'app',
    burst: row.burst ?? false,
  });

  /** @param {string} id */
  async function getReport(id) {
    const row = await read((stores) => stores.reports.find(id));
    if (!row) throw new ServiceError('NOT_FOUND');
    const pub = await publicIdsOf([row.reporterId, row.targetId]);
    const prior = await read((stores) => stores.reports.countAgainst(row.targetId, row.id));
    return {
      ...summary(row, pub),
      evidence: {
        card: row.evidence.card ?? null,
        messages: row.evidence.messages ?? [],
        note: row.evidence.note ?? null,
      },
      priorReportsAgainstTarget: prior,
    };
  }

  /** @param {{ status: string, cursor?: string, limit: number, priority?: string }} query */
  async function listReports({ status, cursor, limit, priority }) {
    const rows = await read((stores) =>
      stores.reports.list({
        status,
        after: decodeCursor(cursor),
        limit: limit + 1,
        priority: priority ?? null,
      }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(
      page.flatMap((/** @type {any} */ r) => [r.reporterId, r.targetId]),
    );
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ r) => summary(r, pub)),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ at: priority ? last.slaDueAt : last.createdAt, id: last.id })
          : null,
    };
  }

  /** @param {any} ban @param {(id: string) => string} pub */
  const banView = (ban, pub) => ({
    banId: ban.id,
    userId: pub(ban.userId),
    reason: ban.reason,
    createdAt: ban.createdAt.toISOString(),
    expiresAt: ban.expiresAt?.toISOString() ?? null,
    liftedAt: ban.liftedAt?.toISOString() ?? null,
  });

  /**
   * Bans a user (emits `user.banned.v1`: identity revokes sessions, matching ends matches,
   * chat closes conversations, discovery hides them). CONFLICT when a ban is already active.
   * @param {{ userId: string, reason: string, expiresAt: string | null, actorId: string, trail?: import('../../../platform/uow.js').AuditTrail, targetId?: string }} input
   *   `trail` (staff): the ban is audited in its transaction (ADR 0025); `targetId` is the public id.
   */
  async function createBan({ userId, reason, expiresAt, actorId, trail, targetId }) {
    const now = clock.now();
    const expiry = expiresAt ? new Date(expiresAt) : null;
    if (expiry && expiry <= now) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'The ban must end in the future.' });
    }
    const id = newId();
    const ban = await uow.run(async ({ stores, emit }) => {
      const current = await stores.bans.activeFor(userId);
      if (current) {
        if (banActive(current, now)) throw new ServiceError('CONFLICT');
        // An expired ban not yet lifted by the nightly job is lifted now.
        await stores.bans.lift(current.id, SYSTEM_ACTOR_ID, now);
        await emit(userUnbanned, { userId, banId: current.id, liftedAt: now.toISOString() });
      }
      await stores.bans.insert({
        id,
        userId,
        reason,
        createdBy: actorId,
        createdAt: now,
        expiresAt: expiry,
      });
      await emit(userBanned, {
        userId,
        banId: id,
        expiresAt: expiry?.toISOString() ?? null,
        bannedAt: now.toISOString(),
      });
      await recordAudit(emit, trail, {
        action: 'ban.create',
        targetType: 'user',
        targetId: targetId ?? userId,
        details: { banId: id, expiresAt: expiry?.toISOString() ?? null },
      });
      return { id, userId, reason, createdAt: now, expiresAt: expiry, liftedAt: null };
    });
    return banView(ban, await publicIdsOf([userId]));
  }

  /**
   * Lifts a ban (idempotent; emits `user.unbanned.v1` once). Matches stay ended.
   * @param {string} banId @param {string} actorId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function liftBan(banId, actorId, trail = null) {
    const now = clock.now();
    const ban = await uow.run(async ({ stores, emit }) => {
      const found = await stores.bans.findForUpdate(banId);
      if (!found) throw new ServiceError('NOT_FOUND');
      // A repeated lift changes nothing but is still the staff member's action: audited too.
      await recordAudit(emit, trail, { action: 'ban.lift', targetType: 'ban', targetId: banId });
      if (found.liftedAt) return found;
      await stores.bans.lift(banId, actorId, now);
      await emit(userUnbanned, { userId: found.userId, banId, liftedAt: now.toISOString() });
      return { ...found, liftedAt: now };
    });
    return banView(ban, await publicIdsOf([ban.userId]));
  }

  /** @param {{ active: boolean, cursor?: string, limit: number }} query */
  async function listBans({ active, cursor, limit }) {
    const rows = await read((stores) =>
      stores.bans.list({
        active,
        before: decodeCursor(cursor),
        limit: limit + 1,
        now: clock.now(),
      }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ b) => b.userId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ b) => banView(b, pub)),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /**
   * Resolves an open report (CONFLICT when already closed). Moderation actions apply to the
   * target: warn records the warning only (shown to the user in a later phase); hide and unhide
   * change the profile; ban creates a ban.
   * @param {string} id
   * @param {{ action: 'dismiss' | 'warn' | 'hide' | 'unhide' | 'ban' | 'restore' | 'request_verification', note: string, banExpiresAt?: string }} input
   * @param {string} actorId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]  Each change (hide, ban, the resolution) is audited in the
   *   transaction that makes it (ADR 0025).
   */
  async function actOnReport(id, input, actorId, trail = null) {
    const row = await read((stores) => stores.reports.find(id));
    if (!row) throw new ServiceError('NOT_FOUND');
    if (row.status !== 'open') throw new ServiceError('CONFLICT');
    const staff = trail
      ? { trail, targetId: (await publicIdsOf([row.targetId]))(row.targetId) }
      : {};
    if (input.action === 'hide') await profiles.hide(row.targetId, staff);
    if (input.action === 'unhide') await profiles.unhide(row.targetId, staff);
    // Phase 15A (ADRs 0033, 0035)
    if (input.action === 'restore') {
      if (!row.contentDisabledAt) {
        throw new ServiceError('CONFLICT', { message: 'Nothing was disabled for this report.' });
      }
      await cases?.flow.restore(row, actorId, trail);
    }
    if (input.action === 'warn') await cases?.flow.warnTarget(row, input.note);
    if (input.action === 'request_verification') {
      await cases?.flow.requestVerification(row.targetId, input.note, row.id, actorId, trail);
    }
    if (input.action === 'ban') {
      const current = await read((stores) => stores.bans.activeFor(row.targetId));
      if (!current || !banActive(current, clock.now())) {
        await createBan({
          userId: row.targetId,
          reason: input.note,
          expiresAt: input.banExpiresAt ?? null,
          actorId,
          ...staff,
        });
      }
    }
    await uow.run(async ({ stores, emit }) => {
      const locked = await stores.reports.findForUpdate(id);
      if (locked?.status !== 'open') throw new ServiceError('CONFLICT');
      await stores.cases.markReviewed(id, clock.now());
      await stores.reports.resolve(id, {
        status: REPORT_ACTIONS.get(input.action),
        resolution: input.action,
        by: actorId,
        note: input.note,
        at: clock.now(),
      });
      await recordAudit(emit, trail, {
        action: `report.${input.action}`,
        targetType: 'report',
        targetId: id,
        details: input.banExpiresAt ? { banExpiresAt: input.banExpiresAt } : {},
      });
    });
    return getReport(id);
  }

  /** Facts for the admin user view. @param {string} userId */
  async function userFacts(userId) {
    const [received, ban] = await read(async (stores) => [
      await stores.reports.countAgainst(userId, SYSTEM_ACTOR_ID),
      await stores.bans.activeFor(userId),
    ]);
    const pub = await publicIdsOf([userId]);
    return {
      reportsReceived: received,
      activeBan: ban && banActive(ban, clock.now()) ? banView(ban, pub) : null,
    };
  }

  // --- ID-card verification -------------------------------------------------------------

  /** @param {string} userId */
  async function assertAwaitingReview(userId) {
    const user = await identity.getUser(userId);
    if (user?.status !== 'pending_review') {
      throw new ServiceError('FORBIDDEN', {
        message: 'ID-card verification is only for accounts waiting for review.',
      });
    }
    if (await read((stores) => stores.verifications.pendingFor(userId))) {
      throw new ServiceError('CONFLICT', { message: 'Your ID is already being reviewed.' });
    }
  }

  /**
   * Phase 30: only an active, face-verified account adds a student ID this way, one at a time.
   * @param {string} userId
   */
  async function assertCanUpgrade(userId) {
    const user = await identity.getUser(userId);
    if (user?.status !== 'active' || user.verificationMethod !== 'face') {
      throw new ServiceError('FORBIDDEN', {
        message: 'Adding a student ID is for face-verified accounts.',
      });
    }
    if (await read((stores) => stores.verifications.pendingFor(userId))) {
      throw new ServiceError('CONFLICT', { message: 'Your ID is already being reviewed.' });
    }
  }

  /** @param {{ contentType: string, sizeBytes: number }} file */
  const checkFile = (file) => {
    if (file.sizeBytes > settings.uploadMaxBytes) throw new ServiceError('FILE_TOO_LARGE');
    if (!EXTENSIONS.has(file.contentType)) throw new ServiceError('UNSUPPORTED_MEDIA_TYPE');
  };

  const createIdCardUploads = useCase(
    'safety.createIdCardUploads',
    /** @param {{ idCard: { contentType: string, sizeBytes: number }, selfie: { contentType: string, sizeBytes: number } }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await assertAwaitingReview(userId);
      checkFile(input.idCard);
      checkFile(input.selfie);
      const submissionId = newId();
      const key = (/** @type {string} */ name, /** @type {string} */ type) =>
        `verification/${submissionId}/${name}.${EXTENSIONS.get(type)}`;
      const idKey = key('id', input.idCard.contentType);
      const selfieKey = key('selfie', input.selfie.contentType);
      const target = async (/** @type {string} */ k, /** @type {any} */ file) => ({
        url: await media.privateObjects.presignPut({
          key: k,
          contentType: file.contentType,
          contentLength: file.sizeBytes,
        }),
        method: /** @type {const} */ ('PUT'),
        headers: { 'content-type': file.contentType, 'content-length': String(file.sizeBytes) },
      });
      const idCard = await target(idKey, input.idCard);
      const selfie = await target(selfieKey, input.selfie);
      await redis.set(
        `safety:idcard:${submissionId}`,
        JSON.stringify({ userId, idKey, selfieKey }),
        'EX',
        SUBMISSION_TTL_S,
      );
      return {
        submissionId,
        idCard,
        selfie,
        expiresAt: new Date(clock.now().getTime() + SUBMISSION_TTL_S * 1000).toISOString(),
      };
    },
    { idempotent: true },
  );

  const submitIdCard = useCase(
    'safety.submitIdCard',
    /** @param {{ submissionId: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const existing = await read((stores) => stores.verifications.find(input.submissionId));
      if (existing) {
        if (existing.userId !== userId) throw new ServiceError('NOT_FOUND');
        return { status: /** @type {const} */ ('pending') };
      }
      const raw = await redis.get(`safety:idcard:${input.submissionId}`);
      const submission = raw ? JSON.parse(raw) : null;
      if (!submission || submission.userId !== userId) throw new ServiceError('NOT_FOUND');
      if (submission.path === 'face_upgrade') {
        // Phase 30 (ADR 0141): an active face account adding its student ID.
        await assertCanUpgrade(userId);
      } else {
        await assertAwaitingReview(userId);
      }
      /** @type {Record<string, unknown>} */
      let fields;
      if (submission.path === 'path2' || submission.path === 'face_upgrade') {
        // Phase 15A: both sides of the ID are sealed; the face check's evidence moves over.
        fields = await /** @type {any} */ (deps).path2Flow.sealSubmission(submission);
      } else {
        for (const k of [submission.idKey, submission.selfieKey]) {
          if (!(await media.privateObjects.exists(k))) {
            throw new ServiceError('UPLOAD_NOT_UPLOADED');
          }
        }
        fields = { idImageKey: submission.idKey, selfieImageKey: submission.selfieKey };
      }
      await uow.run(async ({ stores }) => {
        const inserted = await stores.verifications
          .insert({
            id: input.submissionId,
            userId,
            ...fields,
            submittedAt: clock.now(),
          })
          .catch((/** @type {any} */ err) => {
            // One pending review per user (unique index).
            if (err?.code === '23505') throw new ServiceError('CONFLICT');
            throw err;
          });
        return inserted;
      });
      return { status: /** @type {const} */ ('pending') };
    },
  );

  /** @param {any} row @param {(id: string) => string} pub */
  const reviewView = async (row, pub) => ({
    reviewId: row.id,
    userId: pub(row.userId),
    status: row.status,
    // A sealed (Phase 15A) image has no URL: the moderator fetches it decrypted and logged.
    idImageUrl:
      row.idImageKey && !row.imagesSealed
        ? await media.privateObjects.signedUrl(row.idImageKey)
        : null,
    selfieImageUrl: row.selfieImageKey
      ? await media.privateObjects.signedUrl(row.selfieImageKey)
      : null,
    submittedAt: row.submittedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    .../** @type {any} */ (
      deps.path2Flow ? await /** @type {any} */ (deps).path2Flow.reviewExtras(row) : {}
    ),
  });

  /** Phase 30 (A3): colleges for the moderator's confirmed-college picker. */
  async function listVerificationColleges() {
    const items = /** @type {{ id: string, name: string }[]} */ (
      await read((stores) => /** @type {any} */ (stores).path2.colleges())
    );
    return { items: items.map((c) => ({ id: c.id, name: c.name })) };
  }

  /** @param {{ status: string, cursor?: string, limit: number }} query */
  async function listVerificationReviews({ status, cursor, limit }) {
    const rows = await read((stores) =>
      stores.verifications.list({ status, after: decodeCursor(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const last = page.at(-1);
    return {
      items: await Promise.all(page.map((/** @type {any} */ r) => reviewView(r, pub))),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.submittedAt, id: last.id }) : null,
    };
  }

  /**
   * Approves (activates the account) or rejects (the student may submit again) a review.
   * Phase 15A: when a same-face account has an active ban (possible ban evasion), approval
   * needs `overrideBanEvasion` and a written reason, kept on the review and audited. Nothing is
   * ever rejected automatically (twins, false matches).
   * @param {string} id
   * Phase 30 (ADR 0141, A3): approving a `face_upgrade` needs `confirmedCollegeId`; the
   * account then becomes a verified student (`verification.student_confirmed.v1`), with its
   * college corrected when the ID shows another one. Both are audited.
   * @param {{ decision: 'approve' | 'reject', reason?: string, overrideBanEvasion?: true, confirmedCollegeId?: string }} input
   * @param {string} actorId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function decideVerification(id, input, actorId, trail = null) {
    const now = clock.now();
    const row = await uow.run(async ({ stores, emit }) => {
      const found = await stores.verifications.findForUpdate(id);
      if (!found) throw new ServiceError('NOT_FOUND');
      if (found.status !== 'pending') throw new ServiceError('CONFLICT');
      const status = input.decision === 'approve' ? 'approved' : 'rejected';
      /** @type {{ collegeId: string, collegeCorrected: boolean } | null} */
      let confirmed = null;
      if (found.path === 'face_upgrade' && status === 'approved') {
        const collegeId = input.confirmedCollegeId;
        if (!collegeId || !(await stores.path2.collegeName(collegeId))) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Choose the college the student ID shows.',
          });
        }
        const user = await identity.getUser(found.userId);
        if (user?.status !== 'active' || user.verificationMethod !== 'face') {
          throw new ServiceError('CONFLICT', {
            message: 'This account can no longer add a student ID.',
          });
        }
        confirmed = { collegeId, collegeCorrected: collegeId !== user.collegeId };
      }
      const others = (found.dedupeHits ?? []).map((/** @type {any} */ h) => h.userId);
      const evasion = others.length > 0 && (await stores.bans.activeAmong(others, now)).length > 0;
      const reason = input.reason?.trim() ?? '';
      if (status === 'approved' && evasion) {
        if (!input.overrideBanEvasion) throw new ServiceError('BAN_EVASION_OVERRIDE_REQUIRED');
        if (reason.length === 0) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Write why this is not the banned person.',
          });
        }
        await stores.verifications.recordBanEvasionOverride(id, { by: actorId, reason });
      }
      await stores.verifications.decide(id, {
        status,
        by: actorId,
        reason: input.reason ?? null,
        at: now,
      });
      await emit(verificationDecided, {
        userId: found.userId,
        reviewId: id,
        decision: status,
        decidedAt: now.toISOString(),
      });
      if (confirmed) {
        await stores.verifications.confirmCollege(id, confirmed.collegeId);
        await emit(verificationStudentConfirmed, {
          userId: found.userId,
          reviewId: id,
          collegeId: confirmed.collegeId,
          collegeCorrected: confirmed.collegeCorrected,
          decidedAt: now.toISOString(),
        });
        if (confirmed.collegeCorrected) {
          // The claimed college was wrong: the correction is its own audited action.
          await recordAudit(emit, trail, {
            action: 'verification.correct_college',
            targetType: 'verification',
            targetId: id,
          });
        }
      }
      // The override's reason is on the review; audit details never hold notes.
      await recordAudit(emit, trail, {
        action:
          evasion && status === 'approved'
            ? 'verification.approve_ban_evasion_override'
            : `verification.${input.decision}`,
        targetType: 'verification',
        targetId: id,
        ...(evasion ? { details: { possibleBanEvasion: true } } : {}),
      });
      return { ...found, status, decidedAt: now };
    });
    // Phase 15A: an approved face joins the collection; the liveness frame goes either way.
    await /** @type {any} */ (deps).path2Flow
      ?.afterDecision(row, row.status)
      .catch((/** @type {unknown} */ err) =>
        logger.error({ err, reviewId: id }, 'face template step after decision failed'),
      );
    const fresh = (await read((stores) => stores.verifications.find(id))) ?? row;
    return reviewView(
      { ...fresh, status: row.status, decidedAt: row.decidedAt },
      await publicIdsOf([row.userId]),
    );
  }

  // --- Photo review queue ---------------------------------------------------------------

  /** @param {{ cursor?: string, limit: number }} query */
  async function listPhotoReviews({ cursor, limit }) {
    const afterId = cursor ? Buffer.from(cursor, 'base64url').toString() : null;
    if (afterId !== null && !/^[0-9a-f-]{36}$/.test(afterId)) {
      throw new ServiceError('VALIDATION_FAILED');
    }
    const rows = await media.listInReview({ afterId, limit: limit + 1 });
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ r) => ({
        photoId: r.uploadId,
        userId: pub(r.userId),
        urls: r.urls,
        reasons: [],
        flaggedAt: (r.flaggedAt ?? clock.now()).toISOString(),
      })),
      nextCursor:
        rows.length > limit && last ? Buffer.from(last.uploadId).toString('base64url') : null,
    };
  }

  /**
   * @param {string} photoId
   * @param {{ decision: 'approve' | 'reject' }} input
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function decidePhoto(photoId, input, trail = null) {
    const outcome = await media.resolveReview(photoId, input.decision, trail);
    if (outcome === 'released') throw new ServiceError('NOT_FOUND');
    if (outcome === 'finished') throw new ServiceError('CONFLICT');
    return {
      photoId,
      status: /** @type {'approved' | 'rejected'} */ (
        input.decision === 'approve' ? 'approved' : 'rejected'
      ),
    };
  }

  // --- Consumers and jobs ---------------------------------------------------------------

  /**
   * `photo.rejected.v1`: counts moderation rejections; a run of them in 30 days opens a system
   * report so staff look at the account.
   * @param {{ uploadId: string, userId: string, reason: string, rejectedAt: string }} payload
   * @param {import('../ports.js').SafetyStores} stores
   * @param {(event: any, payload: unknown) => Promise<number>} emit
   */
  async function onPhotoRejected(payload, stores, emit) {
    if (payload.reason !== 'moderation') return;
    const at = new Date(payload.rejectedAt);
    await stores.rejections.record(payload.uploadId, payload.userId, at);
    const since = new Date(clock.now().getTime() - OFFENCE_WINDOW_MS);
    const offence = isRepeatOffence({
      reason: payload.reason,
      rejectionsInWindow: await stores.rejections.countSince(payload.userId, since),
      threshold: settings.rejectionsForReview,
      alreadyOpen: await stores.reports.openSystemReportFor(payload.userId, SYSTEM_ACTOR_ID),
    });
    if (!offence) return;
    const id = newId();
    const now = clock.now();
    const evidence = {
      card: null,
      messages: [],
      note: `${settings.rejectionsForReview} or more photos rejected by moderation in 30 days.`,
    };
    await stores.reports.insert({
      id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.userId,
      context: 'profile',
      reason: 'inappropriate_content',
      evidence,
      createdAt: now,
    });
    await emit(reportCreated, {
      reportId: id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.userId,
      context: 'profile',
      reason: 'inappropriate_content',
      createdAt: now.toISOString(),
    });
  }

  /**
   * `safety.retentionTick` (nightly): lifts expired bans (emitting `user.unbanned.v1`), deletes
   * ID images 30 days after the decision, report evidence 1 year after close, bans 30 days
   * after they ended, and offence counts after 30 days.
   */
  async function retention() {
    const now = clock.now();
    const expired = await read((stores) => stores.bans.expired(now, 500));
    for (const ban of expired) {
      await uow.run(async ({ stores, emit }) => {
        const locked = await stores.bans.findForUpdate(ban.id);
        if (!locked || locked.liftedAt) return;
        await stores.bans.lift(ban.id, SYSTEM_ACTOR_ID, now);
        await emit(userUnbanned, {
          userId: ban.userId,
          banId: ban.id,
          liftedAt: now.toISOString(),
        });
      });
    }
    const images = await read((stores) =>
      stores.verifications.imagesDecidedBefore(new Date(now.getTime() - 30 * DAY_MS), 500),
    );
    const keys = images.flatMap((/** @type {any} */ r) =>
      [r.idImageKey, r.selfieImageKey, r.idBackImageKey, r.livenessFrameKey].filter(Boolean),
    );
    await media.privateObjects.remove(keys);
    const counts = await uow.run(async ({ stores }) => {
      await stores.verifications.clearImages(images.map((/** @type {any} */ r) => r.id));
      return {
        reports: await stores.reports.purgeClosed(new Date(now.getTime() - 365 * DAY_MS)),
        chatFlags: await stores.reports.purgeChatFlags(
          new Date(now.getTime() - 30 * DAY_MS),
          new Date(now.getTime() - 365 * DAY_MS),
        ),
        bans: await stores.bans.purgeFinished(new Date(now.getTime() - 30 * DAY_MS)),
        rejections: await stores.rejections.purge(new Date(now.getTime() - OFFENCE_WINDOW_MS)),
      };
    });
    return { liftedBans: expired.length, idImages: keys.length, ...counts };
  }

  return {
    report,
    // Phase 15A, Stage 5: the public grievance form files reports too (via public_form).
    fileReport,
    createIdCardUploads,
    submitIdCard,
    admin: {
      listReports,
      getReport,
      actOnReport,
      createBan,
      liftBan,
      listBans,
      userFacts,
      listVerificationReviews,
      listVerificationColleges,
      decideVerification,
      listPhotoReviews,
      decidePhoto,
    },
    onPhotoRejected,
    retention,
  };
}
