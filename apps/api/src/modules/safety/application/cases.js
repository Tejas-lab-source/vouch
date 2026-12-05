// @ts-check
import {
  appealDecided,
  reportContentDisabled,
  reportCreated,
  reportSlaAlert,
  ServiceError,
  userWarned,
  verificationRequested,
} from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import {
  alertsDue,
  banActive,
  decodeCursor,
  encodeCursor,
  falseReportStep,
  legacyReason,
  slaDueAt,
  SYSTEM_ACTOR_ID,
} from '../domain/reports.js';

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;

/** The category a priority chat-scanning rule files a report under (ADR 0034). */
const RULE_CATEGORY = new Map([
  ['sextortion', 'blackmail_extortion'],
  ['minor_age', 'suspected_minor'],
  ['threat', 'threat'],
]);

/**
 * @typedef {object} CaseSettings
 * @property {import('../domain/reports.js').SlaRules} sla
 * @property {number} reporterMinAccountDays  REPORTER_MIN_ACCOUNT_DAYS: younger accounts do not count toward a hide.
 * @property {number} investigateReporters  REPORT_INVESTIGATE_REPORTERS (5) eligible people…
 * @property {number} investigateDays  …within REPORT_INVESTIGATE_DAYS (30) make it a priority case.
 * @property {number} burstHours  REPORT_BURST_HOURS
 * @property {number} burstLinked  REPORT_BURST_LINKED: this many linked reporters is a burst.
 * @property {{ warnAfter: number, limitAfter: number }} falseReports  FALSE_REPORT_WARN_AFTER / _LIMIT_AFTER.
 * @property {number} requestVerificationDays  REQUEST_VERIFICATION_DAYS.
 * @property {number} limitedReportsPerDay  Reports a day for a rate-limited reporter (1).
 */

/**
 * Priority cases and their follow-ups (Phase 15A, ADRs 0033–0035):
 * - "disable first, review after" for NCII and impersonation, at once and with no human in
 *   the loop; an immediate hide for a suspected minor; deadlines and SLA alerts
 * - eligible reporters, the investigation threshold and the burst detector
 * - restores, with wrongful-report tracking (a warning, then a rate limit)
 * - warnings, verification requests, chat-scanning flags and ban appeals
 * @param {import('../ports.js').SafetyDeps & { settings: any, cases: CaseSettings }} deps
 */
export function makeCases(deps) {
  const { useCase, uow, read, identity, profiles, clock, newId, logger } = deps;
  const settings = deps.cases;
  const nextId = /** @type {() => string} */ (newId);

  /** @param {readonly string[]} ids */
  const publicIdsOf = async (ids) => {
    const users = await identity.getUsersByIds([...new Set(ids)]);
    const map = new Map(users.map((u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? 'erased-account-0000';
  };

  // --- after a report is filed ------------------------------------------------------------

  /**
   * Disables what was reported, at once (NCII and impersonation), or hides the profile (a
   * suspected minor). Records when; the SLA tick retries anything that failed.
   * @param {any} report  The stored row (camelCase).
   */
  async function disableNow(report) {
    try {
      // Phase 15B (ADR 0041): a post or club is disabled by the module that owns it.
      if (isContent(report)) {
        await contentAction(report, 'disable');
        await uow.run(({ stores }) => stores.cases.markDisabled(report.id, clock.now()));
        return true;
      }
      await profiles.hide(report.targetId, {}, 'priority_report');
      if (report.priority === 'ncii' && report.photoIds?.length > 0) {
        await profiles.setPhotosDisabled(report.targetId, report.photoIds, true);
      }
      const at = clock.now();
      await uow.run(async ({ stores, emit }) => {
        if (report.priority === 'ncii' && report.conversationId && report.messageSeqs?.length > 0) {
          await emit(reportContentDisabled, {
            reportId: report.id,
            conversationId: report.conversationId,
            seqs: report.messageSeqs.map(Number),
            disabled: true,
            at: at.toISOString(),
          });
        }
        await stores.cases.markDisabled(report.id, at);
      });
      return true;
    } catch (err) {
      logger.error({ err, reportId: report.id }, 'automatic disable failed; the SLA tick retries');
      return false;
    }
  }

  /** @param {{ targetType?: string }} report */
  const isContent = (report) => (report.targetType ?? 'user') !== 'user';

  /**
   * Asks the module that owns a post or club to disable, restore or remove it (pipeline
   * `safety.contentAction`, failClosed): safety never depends on that module (ADR 0041).
   * @param {any} report @param {'disable' | 'restore' | 'remove'} action @param {string | null} [reason]
   */
  async function contentAction(report, action, reason = null) {
    const results = await /** @type {any} */ (deps).pipelines.collect('safety.contentAction', {
      action,
      targetType: report.targetType,
      targetRef: report.targetRef,
      imageIds: report.photoIds ?? [],
      reportId: report.id,
      reason,
    });
    if (!results.some((/** @type {any} */ r) => r.value.applied)) {
      throw new Error(`no module applied ${action} to ${report.targetType} ${report.targetRef}`);
    }
  }

  /** @param {string} userId */
  const accountAgeDays = async (userId) => {
    const user = await identity.getUser(userId);
    return user ? (clock.now().getTime() - new Date(user.createdAt).getTime()) / DAY_MS : 0;
  };

  /**
   * Reporters that count: accounts older than REPORTER_MIN_ACCOUNT_DAYS and not rate-limited
   * for false reports.
   * @param {readonly string[]} reporterIds
   */
  async function eligible(reporterIds) {
    const out = [];
    for (const id of new Set(reporterIds)) {
      if (id === SYSTEM_ACTOR_ID) continue;
      const standing = await read((stores) => stores.cases.standing(id));
      if (standing?.limitedUntil && standing.limitedUntil > clock.now()) continue;
      if ((await accountAgeDays(id)) >= settings.reporterMinAccountDays) out.push(id);
    }
    return out;
  }

  /**
   * Burst detector: many reports against one person in a short time from accounts created
   * close together (likely one person or a group) is brigading, not a real signal. Those
   * reports are marked and do not hide anyone automatically.
   * @param {string} targetId @param {any} [report]  Phase 15B: a content report (by target ref).
   */
  async function detectBurst(targetId, report = null) {
    const since = new Date(clock.now().getTime() - settings.burstHours * HOUR_MS);
    const recent = await read((stores) =>
      report && isContent(report)
        ? stores.reports.recentAgainstRef(report.targetType, report.targetRef, since)
        : stores.cases.recentAgainst(targetId, since),
    );
    if (recent.length < settings.burstLinked) return false;
    const users = await identity.getUsersByIds(recent.map((/** @type {any} */ r) => r.reporterId));
    const created = users.map((u) => new Date(/** @type {any} */ (u).createdAt).getTime());
    const window = settings.burstHours * 2 * HOUR_MS;
    let linked = 0;
    for (const start of created) {
      const inWindow = created.filter((t) => t >= start && t - start <= window).length;
      linked = Math.max(linked, inWindow);
    }
    if (linked < settings.burstLinked) return false;
    await uow.run(({ stores }) =>
      stores.cases.markBurst(recent.map((/** @type {any} */ r) => r.id)),
    );
    return true;
  }

  /**
   * Runs right after a report commits. Returns whether the standard auto-hide may run.
   * @param {any} report
   */
  async function afterFiled(report) {
    if (report.priority === 'ncii' || report.priority === 'urgent') await disableNow(report);
    if (await detectBurst(report.targetId, report)) return { allowAutoHide: false };
    // The investigation threshold: enough eligible people make it a priority case.
    const since = new Date(clock.now().getTime() - settings.investigateDays * DAY_MS);
    const content = isContent(report);
    const recent = await read((stores) =>
      content
        ? stores.reports.recentAgainstRef(report.targetType, report.targetRef, since)
        : stores.cases.recentAgainst(report.targetId, since),
    );
    const people = await eligible(recent.map((/** @type {any} */ r) => r.reporterId));
    if (people.length >= settings.investigateReporters) {
      const due = slaDueAt('priority', clock.now(), settings.sla);
      await uow.run(({ stores }) =>
        content
          ? stores.cases.escalateRef(report.targetType, report.targetRef, 'priority', due)
          : stores.cases.escalate(report.targetId, 'priority', due),
      );
    }
    return { allowAutoHide: true, eligible };
  }

  /** How many reports a day this reporter may file. @param {string} reporterId */
  async function reportsPerDayFor(reporterId) {
    const standing = await read((stores) => stores.cases.standing(reporterId));
    return standing?.limitedUntil && standing.limitedUntil > clock.now()
      ? settings.limitedReportsPerDay
      : deps.settings.reportsPerDay;
  }

  // --- moderator actions --------------------------------------------------------------------

  /**
   * Restores what was disabled automatically and marks the report wrongful. The reporter's
   * wrongful count goes up: a warning at FALSE_REPORT_WARN_AFTER, a rate limit at _LIMIT_AFTER.
   * @param {any} report @param {string} actorId @param {any} trail
   */
  async function restore(report, actorId, trail) {
    if (isContent(report)) {
      await contentAction(report, 'restore');
    } else {
      await profiles.lift(report.targetId, 'priority_report');
      if (report.photoIds?.length > 0) {
        await profiles.setPhotosDisabled(report.targetId, report.photoIds, false);
      }
    }
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      if (report.conversationId && report.messageSeqs?.length > 0) {
        await emit(reportContentDisabled, {
          reportId: report.id,
          conversationId: report.conversationId,
          seqs: report.messageSeqs.map(Number),
          disabled: false,
          at: at.toISOString(),
        });
      }
      await stores.cases.markRestored(report.id, actorId, at);
      await recordAudit(emit, trail, {
        action: 'report.restored',
        targetType: 'report',
        targetId: report.id,
      });
      if (report.reporterId === SYSTEM_ACTOR_ID) return;
      const standing = await stores.cases.addWrongful(report.reporterId, at);
      const step = falseReportStep(standing.wrongfulReports, settings.falseReports);
      if (step === 'limit') {
        await stores.cases.setStanding(report.reporterId, {
          warnedAt: null,
          limitedUntil: new Date(at.getTime() + 30 * DAY_MS),
        });
      }
      if (step !== 'none' && !(step === 'warn' && standing.warnedAt)) {
        await issueWarning(
          { stores, emit },
          report.reporterId,
          step === 'limit'
            ? 'Several of your reports were not upheld. You can file one report a day for 30 days.'
            : 'Some of your reports were not upheld. Please report only real problems.',
          report.id,
        );
        if (step === 'warn') {
          await stores.cases.setStanding(report.reporterId, { warnedAt: at, limitedUntil: null });
        }
      }
    });
  }

  /**
   * @param {{ stores: any, emit: (e: any, p: any) => Promise<unknown> }} tx
   * @param {string} userId @param {string} reason @param {string | null} reportId
   */
  async function issueWarning({ stores, emit }, userId, reason, reportId) {
    const id = nextId();
    const at = clock.now();
    await stores.cases.insertWarning({ id, userId, reason, reportId, at });
    await emit(userWarned, { userId, warningId: id, createdAt: at.toISOString() });
    return id;
  }

  /** The moderator's "warn" on a report: the target sees it in the app. @param {any} report @param {string} note */
  const warnTarget = (report, note) =>
    uow.run((tx) => issueWarning(tx, report.targetId, note, report.id));

  /**
   * Asks a user for a live face check (ADR 0035): the profile is hidden until it passes or a
   * moderator decides; due in REQUEST_VERIFICATION_DAYS.
   * @param {string} userId @param {string} reason @param {string | null} reportId @param {string} actorId @param {any} trail
   */
  async function requestVerification(userId, reason, reportId, actorId, trail = null) {
    const at = clock.now();
    const id = nextId();
    const dueAt = new Date(at.getTime() + settings.requestVerificationDays * DAY_MS);
    const created = await uow.run(async ({ stores, emit }) => {
      const inserted = await stores.cases.insertRequest({
        id,
        userId,
        requestedBy: actorId,
        reportId,
        reason,
        dueAt,
        at,
      });
      if (!inserted) return false; // one open request per user
      await emit(verificationRequested, {
        userId,
        requestId: id,
        status: 'open',
        dueAt: dueAt.toISOString(),
        at: at.toISOString(),
      });
      await recordAudit(emit, trail, {
        action: 'verification.requested',
        targetType: 'user',
        targetId: userId,
      });
      return true;
    });
    if (created) await profiles.hide(userId, {}, 'verification_request');
    return created;
  }

  /**
   * After a passed face check on a moderator's request (path2 calls it). Owner rule: the check
   * is never matched against the profile photos.
   * - Path 2 (`matchPath: 'path2'`): already matched against the sealed reference photo, so the
   *   request passes and the hide is lifted.
   * - Path 1: liveness only; the sealed best frame waits (`in_review`) for a moderator, who
   *   compares it with the profile photos by eye. The profile stays hidden until then.
   * The frame is deleted after the decision, or after PENDING_FRAME_MAX_DAYS.
   * @param {string} userId
   * @param {{ passed: boolean, faceCheckId: string, frameKey: string | null, matchPath?: 'path1' | 'path2' }} result
   */
  async function closeRequest(userId, { passed, faceCheckId, frameKey, matchPath = 'path2' }) {
    const open = await read((stores) => stores.cases.openRequest(userId));
    if (!open || !passed) return false;
    const at = clock.now();
    const status = matchPath === 'path2' ? 'passed' : 'in_review';
    const changed = await uow.run(async ({ stores, emit }) => {
      const done =
        status === 'passed'
          ? await stores.cases.closeRequest(open.id, {
              status,
              faceCheckId,
              frameKey,
              at,
              matchPath,
            })
          : await stores.cases.requestToReview(open.id, { faceCheckId, frameKey });
      if (!done) return false;
      await emit(verificationRequested, {
        userId,
        requestId: open.id,
        status,
        dueAt: open.dueAt.toISOString(),
        at: at.toISOString(),
      });
      return true;
    });
    if (changed && status === 'passed') await profiles.lift(userId, 'verification_request');
    return changed;
  }

  /**
   * The moderator's decision on a Path 1 face check (ADR 0035): they looked at the sealed best
   * frame next to the profile photos. A missing face in the profile photos is never a reason
   * to fail: the photos need not show a face. Passing lifts the hide; failing keeps it (the
   * moderator may then act on the report). The frame is deleted either way. A possible ban
   * evasion (the face matches a banned account) needs the written override.
   * @param {string} id
   * @param {{ decision: 'pass' | 'fail', note: string, overrideBanEvasion?: boolean }} input
   * @param {string} actorId @param {any} trail
   */
  async function decideRequest(id, input, actorId, trail = null) {
    const at = clock.now();
    const pending = await read((stores) => stores.cases.requestById(id));
    if (!pending) throw new ServiceError('NOT_FOUND');
    if (pending.status !== 'in_review') throw new ServiceError('CONFLICT');
    const evasion = await possibleBanEvasionOf(pending);
    if (input.decision === 'pass' && evasion && !input.overrideBanEvasion) {
      throw new ServiceError('BAN_EVASION_OVERRIDE_REQUIRED');
    }
    const status = input.decision === 'pass' ? 'passed' : 'failed';
    const row = await uow.run(async ({ stores, emit }) => {
      const found = await stores.cases.requestForUpdate(id);
      if (!found) throw new ServiceError('NOT_FOUND');
      if (!(await stores.cases.decideRequest(id, { status, by: actorId, note: input.note, at }))) {
        throw new ServiceError('CONFLICT');
      }
      await emit(verificationRequested, {
        userId: found.userId,
        requestId: id,
        status,
        dueAt: found.dueAt.toISOString(),
        at: at.toISOString(),
      });
      // The reason is kept on the request (decision_note); audit details never hold notes.
      await recordAudit(emit, trail, {
        // The audit log's action names are `<word>.<words>` (no underscore in the first word).
        action:
          evasion && status === 'passed'
            ? 'verification.request_passed_ban_evasion_override'
            : `verification.request_${status}`,
        targetType: 'verification_request',
        targetId: id,
        ...(evasion ? { details: { possibleBanEvasion: true } } : {}),
      });
      return { ...found, status, decidedAt: at, frameKey: null };
    });
    if (pending.frameKey) {
      await /** @type {any} */ (deps).media.privateObjects
        .remove([pending.frameKey])
        .catch((/** @type {unknown} */ err) =>
          logger.error({ err, requestId: id }, 'request frame delete failed; retention retries'),
        );
    }
    if (status === 'passed') await profiles.lift(row.userId, 'verification_request');
    return requestView(row, await publicIdsOf([row.userId]));
  }

  /**
   * Whether the request's face check matched an account with an active ban (ADR 0032).
   * @param {any} request
   */
  async function possibleBanEvasionOf(request) {
    if (!request.faceCheckId) return false;
    const check = await read((stores) => stores.path2.faceCheck(request.faceCheckId));
    const others = (check?.dedupeHits ?? []).map((/** @type {any} */ h) => h.userId);
    if (others.length === 0) return false;
    const banned = await read((stores) => stores.bans.activeAmong(others, clock.now()));
    return banned.length > 0;
  }

  /** @param {any} r @param {(id: string) => string} pub */
  async function requestView(r, pub) {
    const inReview = r.status === 'in_review';
    return {
      requestId: r.id,
      userId: pub(r.userId),
      reason: r.reason,
      status: r.status,
      dueAt: r.dueAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      matchPath: r.matchPath ?? null,
      images: inReview && r.frameKey ? ['liveness'] : [],
      // What the moderator compares the frame with, by eye only (never matched automatically).
      profilePhotoUrls: inReview ? await profiles.photoUrlsOf(r.userId) : [],
      possibleBanEvasion: inReview ? await possibleBanEvasionOf(r) : false,
      decidedAt: r.decidedAt?.toISOString() ?? null,
    };
  }

  /**
   * The sealed best frame of a request in review, for the moderator (decrypted and logged).
   * @param {string} id @param {string} staffId @param {any} trail
   */
  async function requestImage(id, staffId, trail = null) {
    const row = await read((stores) => stores.cases.requestById(id));
    if (!row || row.status !== 'in_review' || !row.frameKey) throw new ServiceError('NOT_FOUND');
    return /** @type {any} */ (deps).path2Flow.openFrame(row.frameKey, row.userId, {
      staffId,
      reference: id,
      trail,
    });
  }

  const getMyVerificationRequest = useCase(
    'safety.getMyVerificationRequest',
    async (_input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const row = await read((stores) => stores.cases.latestRequest(userId));
      return {
        request: row
          ? { requestId: row.id, status: row.status, dueAt: row.dueAt.toISOString() }
          : null,
      };
    },
  );

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listVerificationRequests({ status, cursor, limit }) {
    const rows = await read((stores) =>
      stores.cases.requests({ status, after: decodeCursor(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const last = page.at(-1);
    return {
      items: await Promise.all(page.map((/** @type {any} */ r) => requestView(r, pub))),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  // --- warnings (the user's side) ---------------------------------------------------------

  /** @param {any} w */
  const warningView = (w) => ({
    warningId: w.id,
    reason: w.reason,
    createdAt: w.createdAt.toISOString(),
    acknowledgedAt: w.acknowledgedAt?.toISOString() ?? null,
  });

  const listMyWarnings = useCase('safety.listMyWarnings', async (_input, ctx) => {
    const rows = await read((stores) =>
      stores.cases.warningsOf(/** @type {string} */ (ctx.actor?.userId)),
    );
    return { items: rows.map(warningView) };
  });

  const acknowledgeWarning = useCase(
    'safety.acknowledgeWarning',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const row = await uow.run(({ stores }) =>
        stores.cases.ackWarning(input.id, /** @type {string} */ (ctx.actor?.userId), clock.now()),
      );
      if (!row) throw new ServiceError('NOT_FOUND');
      return warningView(row);
    },
  );

  // --- chat-scanning flags ----------------------------------------------------------------

  /**
   * `message.flagged.v1`: stores the flag (the message and the 5 before it). A priority rule
   * also files a system report under its category, so the priority rules (a hide for a
   * suspected minor, deadlines) apply.
   * @param {any} payload @param {{ tx: any, emit: (e: any, p: any) => Promise<unknown> }} context
   */
  async function onMessageFlagged(payload, { tx, emit }) {
    const stores = deps.storesFor(tx);
    const inserted = await stores.cases.insertFlag({
      id: nextId(),
      ...payload,
      at: new Date(payload.flaggedAt),
    });
    if (!inserted || payload.severity !== 'priority') return;
    const category = RULE_CATEGORY.get(payload.ruleId) ?? 'harassment';
    const priority = category === 'suspected_minor' ? 'urgent' : 'priority';
    const id = nextId();
    const now = clock.now();
    await stores.reports.insert({
      id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.senderId,
      context: 'chat',
      reason: legacyReason(category),
      category,
      priority,
      via: 'chat_scan',
      slaDueAt: slaDueAt(priority, now, settings.sla),
      conversationId: payload.conversationId,
      messageSeqs: [payload.seq],
      evidence: {
        card: null,
        messages: [],
        note: `Chat scan: ${payload.ruleId} v${payload.ruleVersion}`,
        scan: payload.context,
      },
      createdAt: now,
    });
    await emit(reportCreated, {
      reportId: id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.senderId,
      context: 'chat',
      reason: legacyReason(category),
      category,
      priority,
      createdAt: now.toISOString(),
    });
    if (priority === 'urgent') {
      // After this consumer commits, the hide runs (the tick retries if it does not).
      setImmediate(() => {
        void disableNow({
          id,
          targetId: payload.senderId,
          priority,
          photoIds: [],
          messageSeqs: [],
        });
      });
    }
  }

  /**
   * `profile.text_flagged.v1` (Phase 16, ADR 0050): a scan rule matched a bio or prompt answer.
   * The text was saved; a system report puts it in front of a moderator under the rule's
   * category and priority. An open report for the same person and category is not repeated.
   * @param {any} payload @param {{ tx: any, emit: (e: any, p: any) => Promise<unknown> }} context
   */
  async function onProfileTextFlagged(payload, { tx, emit }) {
    const stores = deps.storesFor(tx);
    const category =
      RULE_CATEGORY.get(payload.ruleId) ??
      (payload.ruleId === 'money_request' ? 'spam' : 'harassment');
    const priority =
      category === 'suspected_minor'
        ? 'urgent'
        : payload.severity === 'priority'
          ? 'priority'
          : 'standard';
    const id = nextId();
    const now = clock.now();
    const inserted = await stores.reports.insertScan({
      id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.userId,
      reason: legacyReason(category),
      category,
      priority,
      slaDueAt: slaDueAt(priority, now, settings.sla),
      createdAt: now,
      evidence: {
        card: null,
        messages: [],
        note: `Profile scan: ${payload.ruleId} v${payload.ruleVersion} in the ${payload.field}. Text: "${payload.text.slice(0, 300)}"`,
      },
    });
    if (!inserted) return;
    await emit(reportCreated, {
      reportId: id,
      reporterId: SYSTEM_ACTOR_ID,
      targetId: payload.userId,
      context: 'profile',
      reason: legacyReason(category),
      category,
      priority,
      createdAt: now.toISOString(),
    });
    if (priority === 'urgent') {
      setImmediate(() => {
        void disableNow({
          id,
          targetId: payload.userId,
          priority,
          photoIds: [],
          messageSeqs: [],
        });
      });
    }
  }

  /** @param {any} f @param {(id: string) => string} pub */
  const flagView = (f, pub) => ({
    flagId: f.id,
    ruleId: f.ruleId,
    ruleVersion: f.ruleVersion,
    severity: f.severity,
    senderId: pub(f.senderId),
    context: (f.context ?? []).map((/** @type {any} */ m) => ({
      seq: m.seq,
      fromFlaggedSender: m.senderId === f.senderId,
      body: m.body,
      createdAt: m.createdAt,
    })),
    status: f.status,
    createdAt: f.createdAt.toISOString(),
  });

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listChatFlags({ status, cursor, limit }) {
    const rows = await read((stores) =>
      stores.cases.flags({ status, after: decodeCursor(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.senderId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ r) => flagView(r, pub)),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /** @param {string} id @param {{ decision: 'confirmed' | 'dismissed' }} input @param {string} actorId @param {any} trail */
  async function decideChatFlag(id, input, actorId, trail = null) {
    const row = await uow.run(async ({ stores, emit }) => {
      const flag = await stores.cases.flagForUpdate(id);
      if (!flag) throw new ServiceError('NOT_FOUND');
      if (flag.status !== 'open') throw new ServiceError('CONFLICT');
      const decided = await stores.cases.decideFlag(id, input.decision, actorId, clock.now());
      await recordAudit(emit, trail, {
        action: `chat_flag.${input.decision}`,
        targetType: 'chat_flag',
        targetId: id,
      });
      return decided;
    });
    return flagView(row, await publicIdsOf([row.senderId]));
  }

  /** Each rule version's precision: confirmed / (confirmed + dismissed). */
  async function chatRulePrecision() {
    const rows = await read((stores) => stores.cases.rulePrecision());
    return {
      items: rows.map((/** @type {any} */ r) => {
        const decided = r.confirmed + r.dismissed;
        return {
          key: `${r.ruleId}@${r.ruleVersion}`,
          ruleId: r.ruleId,
          ruleVersion: r.ruleVersion,
          confirmed: r.confirmed,
          dismissed: r.dismissed,
          open: r.open,
          precision: decided === 0 ? null : r.confirmed / decided,
        };
      }),
      nextCursor: null,
    };
  }

  // --- appeals ------------------------------------------------------------------------------

  /** The banned user and active ban of an appeal-only token, or SECURITY_LINK_INVALID. @param {string} token */
  async function appealant(token) {
    const userId = await /** @type {any} */ (identity).resolveAppealToken(token);
    if (!userId) throw new ServiceError('SECURITY_LINK_INVALID');
    const ban = await read((stores) => stores.bans.activeFor(userId));
    return { userId, ban: ban && banActive(ban, clock.now()) ? ban : null };
  }

  /** @param {string} ip */
  const limitIp = (ip) =>
    deps.rateLimiter.hit([{ key: `safety:appeal:ip:${ip}`, max: 20, windowMs: HOUR_MS }], {
      failClosed: true,
    });

  const submitAppeal = useCase(
    'safety.submitAppeal',
    /** @param {{ token: string, statement: string }} input */
    async (input, ctx) => {
      await limitIp(ctx.ip ?? 'unknown');
      const { userId, ban } = await appealant(input.token);
      if (!ban) throw new ServiceError('SECURITY_LINK_INVALID');
      const id = nextId();
      const inserted = await uow.run(({ stores }) =>
        stores.cases.insertAppeal({
          id,
          banId: ban.id,
          userId,
          statement: input.statement,
          at: clock.now(),
        }),
      );
      if (!inserted) throw new ServiceError('APPEAL_EXISTS');
      return { appealId: id, status: /** @type {const} */ ('pending') };
    },
    { authz: 'public' },
  );

  const getAppealStatus = useCase(
    'safety.getAppealStatus',
    /** @param {{ token: string }} input */
    async (input, ctx) => {
      await limitIp(ctx.ip ?? 'unknown');
      const { userId, ban } = await appealant(input.token);
      // The current ban's appeal; once a ban is lifted (an overturned appeal), the latest one.
      const appeal = ban
        ? await read((stores) => stores.cases.appealForBan(ban.id))
        : await read((stores) => stores.cases.latestAppealFor(userId));
      return {
        status: appeal ? appeal.status : 'none',
        decidedAt: appeal?.decidedAt?.toISOString() ?? null,
      };
    },
    { authz: 'public' },
  );

  /** @param {any} a @param {(id: string) => string} pub */
  const appealView = (a, pub) => ({
    appealId: a.id,
    userId: pub(a.userId),
    banReason: a.banReason,
    statement: a.statement,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    decidedAt: a.decidedAt?.toISOString() ?? null,
  });

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listAppeals({ status, cursor, limit }) {
    const rows = await read((stores) =>
      stores.cases.appeals({ status, after: decodeCursor(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ r) => appealView(r, pub)),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /**
   * Upholds or overturns. Overturning lifts the ban through `liftBan` (user.unbanned.v1 follows,
   * which deletes the kept face templates).
   * @param {string} id @param {{ decision: 'upheld' | 'overturned', note: string }} input
   * @param {string} actorId @param {any} trail
   * @param {(banId: string, actorId: string, trail: any) => Promise<unknown>} liftBan
   */
  async function decideAppeal(id, input, actorId, trail, liftBan) {
    const at = clock.now();
    const row = await uow.run(async ({ stores, emit }) => {
      const appeal = await stores.cases.appealForUpdate(id);
      if (!appeal) throw new ServiceError('NOT_FOUND');
      if (appeal.status !== 'pending') throw new ServiceError('CONFLICT');
      await stores.cases.decideAppeal(id, {
        status: input.decision,
        by: actorId,
        note: input.note,
        at,
      });
      await emit(appealDecided, {
        appealId: id,
        userId: appeal.userId,
        banId: appeal.banId,
        decision: input.decision,
        decidedAt: at.toISOString(),
      });
      await recordAudit(emit, trail, {
        action: `appeal.${input.decision}`,
        targetType: 'appeal',
        targetId: id,
      });
      return { ...appeal, status: input.decision, decidedAt: at };
    });
    if (input.decision === 'overturned') await liftBan(row.banId, actorId, trail);
    return appealView(row, await publicIdsOf([row.userId]));
  }

  // --- the SLA tick (every 5 minutes) -----------------------------------------------------

  async function slaTick() {
    const now = clock.now();
    const open = await read((stores) => stores.cases.openPriority(500));
    // Gauges for the Grafana alerts: NCII cases past their 2-hour deadline without a review,
    // and any NCII case whose automatic disable has not happened yet.
    const ncii = open.filter((/** @type {any} */ r) => r.priority === 'ncii');
    const gauge = (
      /** @type {string} */ name,
      /** @type {string} */ help,
      /** @type {number} */ v,
    ) => /** @type {any} */ (deps).metrics?.setGauge(name, help, {}, v);
    gauge(
      'vouch_ncii_cases_overdue',
      'Phase 15A: open intimate-image or impersonation reports past their deadline, unreviewed.',
      ncii.filter((/** @type {any} */ r) => !r.reviewedAt && r.slaDueAt && r.slaDueAt < now).length,
    );
    gauge(
      'vouch_ncii_disable_pending',
      'Phase 15A: open intimate-image or impersonation reports not yet disabled automatically.',
      ncii.filter((/** @type {any} */ r) => !r.contentDisabledAt).length,
    );
    let alerts = 0;
    for (const report of open) {
      // A disable that failed (a dependency was down) is retried every tick.
      if (
        (report.priority === 'ncii' || report.priority === 'urgent') &&
        !report.contentDisabledAt
      ) {
        if (await disableNow(report)) report.contentDisabledAt = clock.now();
      }
      for (const hour of alertsDue(report, now, settings.sla)) {
        await uow.run(async ({ stores, emit }) => {
          await stores.cases.addAlert(report.id, hour);
          await emit(reportSlaAlert, {
            reportId: report.id,
            priority: report.priority,
            category: report.category ?? report.reason,
            hoursOpen: Math.floor((now.getTime() - report.createdAt.getTime()) / HOUR_MS),
            dueAt: (report.slaDueAt ?? now).toISOString(),
            contentDisabled: Boolean(report.contentDisabledAt),
          });
        });
        alerts += 1;
      }
    }
    // Verification requests past their deadline: the profile stays hidden for a moderator.
    const overdue = await read((stores) => stores.cases.overdueRequests(now, 200));
    for (const r of overdue) {
      await uow.run(async ({ stores, emit }) => {
        if (await stores.cases.closeRequest(r.id, { status: 'expired', at: now })) {
          await emit(verificationRequested, {
            userId: r.userId,
            requestId: r.id,
            status: 'expired',
            dueAt: r.dueAt.toISOString(),
            at: now.toISOString(),
          });
        }
      });
    }
    return { alerts, expired: overdue.length };
  }

  return {
    afterFiled,
    contentAction,
    reportsPerDayFor,
    restore,
    warnTarget,
    requestVerification,
    closeRequest,
    decideRequest,
    requestImage,
    getMyVerificationRequest,
    listVerificationRequests,
    listMyWarnings,
    acknowledgeWarning,
    onMessageFlagged,
    onProfileTextFlagged,
    listChatFlags,
    decideChatFlag,
    chatRulePrecision,
    submitAppeal,
    getAppealStatus,
    listAppeals,
    decideAppeal,
    slaTick,
  };
}
