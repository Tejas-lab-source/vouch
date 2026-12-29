// @ts-check

const DAY = 24 * 3600 * 1000;

/**
 * Graduation re-verification (Phase 15A, ADR 0038). A college-email account proves it is still
 * a student once its graduation year ends: from `GRADUATION_DATE` of `gradYear` (default
 * 1 July) the profile is hidden until a new college-email code confirms a later year.
 * Reminders start `GRADUATION_REMINDER_DAYS` before. ID-verified accounts are not affected.
 *
 * @typedef {'ok' | 'due_soon' | 'lapsed' | 'needs_grad_year' | 'not_applicable'} GraduationStatus
 * @typedef {{ date: string, reminderDays: number }} GraduationRules  `date` is `MM-DD`.
 */

/**
 * When the graduation year ends (00:00 IST on `date` of that year).
 * @param {number} gradYear
 * @param {string} date  `MM-DD`
 */
export function graduationDueAt(gradYear, date) {
  return new Date(`${String(gradYear).padStart(4, '0')}-${date}T00:00:00+05:30`);
}

/**
 * Phase 30 (ADR 0141, D6): the lapse applies to college-email accounts and to face accounts
 * whose student ID was approved (`faceUpgradedAt`); other student-ID accounts are unchanged.
 * @param {{ verificationMethod?: string, gradYear: number | null, faceUpgradedAt?: Date | null }} user
 * @param {Date} now
 * @param {GraduationRules} rules
 * @returns {{ status: GraduationStatus, dueAt: Date | null }}
 */
export function graduationOf(user, now, rules) {
  const method = user.verificationMethod ?? 'college_email';
  if (method !== 'college_email' && !(method === 'id_card' && user.faceUpgradedAt)) {
    return { status: 'not_applicable', dueAt: null };
  }
  if (user.gradYear === null) return { status: 'needs_grad_year', dueAt: null };
  const dueAt = graduationDueAt(user.gradYear, rules.date);
  if (now.getTime() >= dueAt.getTime()) return { status: 'lapsed', dueAt };
  if (now.getTime() >= dueAt.getTime() - rules.reminderDays * DAY) {
    return { status: 'due_soon', dueAt };
  }
  return { status: 'ok', dueAt };
}

/**
 * Whether a graduation year can be accepted now: its end must still be ahead.
 * @param {number} gradYear @param {Date} now @param {GraduationRules} rules
 */
export function acceptableGradYear(gradYear, now, rules) {
  return graduationDueAt(gradYear, rules.date).getTime() > now.getTime();
}
