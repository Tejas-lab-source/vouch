// @ts-check

/**
 * The reporter id of reports safety files itself (repeat photo offences). A fixed UUIDv7 that
 * no user can have (users get time-ordered ids from 2026 on).
 */
export const SYSTEM_ACTOR_ID = '00000000-0000-7000-8000-000000000001';

/** Public id shown for a user whose account has been erased (reports outlive accounts). */
export const ERASED_PUBLIC_ID = 'erased-account-0000';

/** Moderation actions on a report and the status each leaves it in. */
export const REPORT_ACTIONS = new Map([
  ['dismiss', 'dismissed'],
  ['warn', 'actioned'],
  ['hide', 'actioned'],
  ['unhide', 'actioned'],
  ['ban', 'actioned'],
  // Phase 15A
  ['restore', 'dismissed'],
  ['request_verification', 'actioned'],
  // Phase 15B (ADR 0041): reported content removed by its owning module.
  ['remove', 'actioned'],
]);

/**
 * Whether a profile should be hidden pending review: at least `threshold` distinct people
 * reported it within the window (owner default: 3 in 7 days).
 * @param {number} distinctReporters
 * @param {number} threshold
 */
export const shouldAutoHide = (distinctReporters, threshold) => distinctReporters >= threshold;

/**
 * Whether a run of moderation rejections opens a system report. Only `moderation` rejections
 * count (a file that is not an image is not an offence).
 * @param {{ reason: string, rejectionsInWindow: number, threshold: number, alreadyOpen: boolean }} input
 */
export const isRepeatOffence = ({ reason, rejectionsInWindow, threshold, alreadyOpen }) =>
  reason === 'moderation' && !alreadyOpen && rejectionsInWindow >= threshold;

/**
 * Whether a ban is active at `now`.
 * @param {{ liftedAt: Date | null, expiresAt: Date | null }} ban
 * @param {Date} now
 */
export const banActive = (ban, now) =>
  ban.liftedAt === null && (ban.expiresAt === null || ban.expiresAt > now);

/**
 * Opaque keyset cursor `<iso>|<uuid>`, base64url.
 * @param {{ at: Date, id: string }} position
 */
export const encodeCursor = ({ at, id }) =>
  Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');

/**
 * @param {string | undefined} cursor
 * @returns {{ at: Date, id: string } | null}
 */
export function decodeCursor(cursor) {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) return null;
  return { at, id: /** @type {string} */ (id) };
}

// --- Phase 15A (ADR 0033): categories, priority and deadlines ----------------------------

/**
 * The precise category of a report. "They are using my photos" on a fake profile is
 * impersonation; the old `underage` is the new `suspected_minor`.
 * @param {string} reason  A `ReportCategory` value.
 * @param {{ photosAreMine?: boolean }} [extra]
 */
export function categoryOf(reason, { photosAreMine = false } = {}) {
  if (reason === 'fake_profile' && photosAreMine) return 'impersonation';
  if (reason === 'underage') return 'suspected_minor';
  return reason;
}

/** Each new category's closest Phase 10 reason (the `reason` field responses still carry). */
const LEGACY_REASON = new Map([
  ['threat', 'harassment'],
  ['blackmail_extortion', 'harassment'],
  ['sexual_content', 'inappropriate_content'],
  ['nudity', 'inappropriate_content'],
  ['intimate_image', 'inappropriate_content'],
  ['suspected_minor', 'underage'],
  ['impersonation', 'fake_profile'],
  // Phase 15B (owner decision D3): a fake event or fee, on posts and clubs.
  ['scam', 'spam'],
]);
/** @param {string} category */
export const legacyReason = (category) => LEGACY_REASON.get(category) ?? category;

/**
 * How fast a report must be handled:
 * - `ncii` (intimate images, impersonation): the content is disabled at once with no human in
 *   the loop (IT Rules: within NCII_ACTION_HOURS, 2 h); a moderator reviews after.
 * - `urgent` (a suspected minor): the profile is hidden at once; reviewed within 24 h.
 * - `priority` (threats, blackmail, sexual content, nudity; Phase 15B: a scam): reviewed
 *   within 24 h.
 * - `standard`: the queue.
 * @param {string} category
 * @returns {'ncii' | 'urgent' | 'priority' | 'standard'}
 */
export function priorityOf(category) {
  if (category === 'intimate_image' || category === 'impersonation') return 'ncii';
  if (category === 'suspected_minor') return 'urgent';
  if (['threat', 'blackmail_extortion', 'sexual_content', 'nudity', 'scam'].includes(category)) {
    return 'priority';
  }
  return 'standard';
}

/**
 * @typedef {{ nciiActionHours: number, nciiAlertHours: number, priorityReviewHours: number, priorityAlertHours: readonly number[] }} SlaRules
 */

/**
 * The deadline of a report, or null for the standard queue.
 * @param {'ncii' | 'urgent' | 'priority' | 'standard'} priority @param {Date} filedAt @param {SlaRules} rules
 */
export function slaDueAt(priority, filedAt, rules) {
  if (priority === 'standard') return null;
  const hours = priority === 'ncii' ? rules.nciiActionHours : rules.priorityReviewHours;
  return new Date(filedAt.getTime() + hours * 3600_000);
}

/**
 * The SLA alerts a report is due now, and has not had. NCII alerts once at NCII_ALERT_HOURS
 * (1 h) while the content is not disabled or the report is not yet reviewed; the 12/20 h
 * alerts are for the other priority cases only.
 * @param {{ priority: string, createdAt: Date, contentDisabledAt: Date | null, reviewedAt: Date | null, alertsSent: number[] }} report
 * @param {Date} now @param {SlaRules} rules
 * @returns {number[]} the alert hours to send
 */
export function alertsDue(report, now, rules) {
  if (report.priority === 'standard') return [];
  const ageHours = (now.getTime() - report.createdAt.getTime()) / 3600_000;
  const sent = new Set(report.alertsSent);
  if (report.priority === 'ncii') {
    const pending = report.contentDisabledAt === null || report.reviewedAt === null;
    return pending && ageHours >= rules.nciiAlertHours && !sent.has(rules.nciiAlertHours)
      ? [rules.nciiAlertHours]
      : [];
  }
  if (report.reviewedAt !== null) return [];
  return rules.priorityAlertHours.filter((h) => ageHours >= h && !sent.has(h));
}

/**
 * What happens to a reporter whose automatic disables keep being restored (owner: a warning,
 * then a rate limit).
 * @param {number} wrongfulReports  After this restore.
 * @param {{ warnAfter: number, limitAfter: number }} rules
 * @returns {'none' | 'warn' | 'limit'}
 */
export function falseReportStep(wrongfulReports, { warnAfter, limitAfter }) {
  if (wrongfulReports >= limitAfter) return 'limit';
  if (wrongfulReports >= warnAfter) return 'warn';
  return 'none';
}
