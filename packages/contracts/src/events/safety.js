// @ts-check
import { z } from 'zod';
import { ReportCategory, ReportContext, ReportPriority, ReportReason } from '../common/codes.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { RestrictableFeature } from '../common/radar.js';
import { defineEvent } from './envelope.js';

export const userBlocked = defineEvent({
  name: 'user.blocked.v1',
  producer: 'safety',
  description: 'One user blocked another. Decks, matches, chats and pushes react.',
  payload: z.strictObject({ blockerId: Uuidv7, blockedId: Uuidv7, blockedAt: Timestamp }),
});

export const reportCreated = defineEvent({
  name: 'report.created.v1',
  producer: 'safety',
  description: 'A report entered the moderation queue.',
  payload: z.strictObject({
    reportId: Uuidv7,
    reporterId: Uuidv7,
    targetId: Uuidv7,
    context: ReportContext,
    reason: ReportReason,
    createdAt: Timestamp,
    category: ReportCategory.optional().describe('Phase 15A: the precise category.'),
    priority: ReportPriority.optional(),
  }),
});

export const userBanned = defineEvent({
  name: 'user.banned.v1',
  producer: 'safety',
  description: 'A user was banned. Identity revokes sessions; discovery and chat hide them.',
  payload: z.strictObject({
    userId: Uuidv7,
    banId: Uuidv7,
    expiresAt: Timestamp.nullable(),
    bannedAt: Timestamp,
  }),
});

export const featureRestricted = defineEvent({
  name: 'feature.restricted.v1',
  producer: 'safety',
  description:
    'Phase 18 (ADR 0069): a user may not use a feature (for now only Radar). The feature ends ' +
    'its live state for them at once.',
  payload: z.strictObject({
    userId: Uuidv7,
    feature: RestrictableFeature,
    restrictionId: Uuidv7,
    restrictedAt: Timestamp,
  }),
});

export const featureRestrictionLifted = defineEvent({
  name: 'feature.restriction_lifted.v1',
  producer: 'safety',
  description: 'Phase 18 (ADR 0069): a feature restriction was lifted (or expired).',
  payload: z.strictObject({
    userId: Uuidv7,
    feature: RestrictableFeature,
    restrictionId: Uuidv7,
    liftedAt: Timestamp,
  }),
});

export const userUnbanned = defineEvent({
  name: 'user.unbanned.v1',
  producer: 'safety',
  description: 'A ban was lifted or expired. Identity reactivates the account.',
  payload: z.strictObject({ userId: Uuidv7, banId: Uuidv7, liftedAt: Timestamp }),
});

export const verificationDecided = defineEvent({
  name: 'verification.decided.v1',
  producer: 'safety',
  description: 'An ID-card verification was approved or rejected. Identity updates the account.',
  payload: z.strictObject({
    userId: Uuidv7,
    reviewId: Uuidv7,
    decision: z.enum(['approved', 'rejected']),
    decidedAt: Timestamp,
  }),
});

/**
 * Phase 30 (ADR 0140): a face sign-up passed its live face check with nothing for a person to
 * look at (no possible duplicate or banned face, an adult age estimate). Identity activates the
 * `pending_review` face account; the account stays method `face` (not a verified student).
 * Never emitted for a provider error, an expired check or a check held for review.
 */
export const verificationFacePassed = defineEvent({
  name: 'verification.face_passed.v1',
  producer: 'safety',
  description:
    'Phase 30: a face sign-up passed the live face check automatically. Identity activates the account.',
  payload: z.strictObject({
    userId: Uuidv7,
    faceCheckId: Uuidv7,
    decidedAt: Timestamp,
  }),
});

/**
 * Phase 30 (ADR 0141, owner correction A3): a moderator approved the student ID of a
 * face-verified account and confirmed its college. Identity makes the method `id_card` and,
 * when the confirmed college differs from the claimed one, corrects it (and clears the campus);
 * profiles follows the college. Emitted with `verification.decided.v1`, in the same transaction.
 */
export const verificationStudentConfirmed = defineEvent({
  name: 'verification.student_confirmed.v1',
  producer: 'safety',
  description:
    'Phase 30: a face account became a verified student (student ID approved, college confirmed).',
  payload: z.strictObject({
    userId: Uuidv7,
    reviewId: Uuidv7,
    collegeId: Uuidv7,
    collegeCorrected: z.boolean(),
    decidedAt: Timestamp,
  }),
});

export const reportContentDisabled = defineEvent({
  name: 'report.content_disabled.v1',
  producer: 'safety',
  description:
    'Phase 15A (ADR 0033, "disable first"): reported chat messages are disabled (or restored ' +
    'after review). Chat stops serving them. Photos and the profile are handled through the ' +
    'profiles API in the same request.',
  payload: z.strictObject({
    reportId: Uuidv7,
    conversationId: Uuidv7,
    seqs: z.array(z.int().min(1)).min(1).max(20),
    disabled: z.boolean(),
    at: Timestamp,
  }),
});

export const userWarned = defineEvent({
  name: 'user.warned.v1',
  producer: 'safety',
  description:
    'Phase 15A (ADR 0035): a warning for the user, shown in the app. Notifications pushes.',
  payload: z.strictObject({ userId: Uuidv7, warningId: Uuidv7, createdAt: Timestamp }),
});

export const verificationRequested = defineEvent({
  name: 'verification.requested.v1',
  producer: 'safety',
  description:
    'Phase 15A (ADR 0035): a moderator asked a user for a live face check. Profiles hides the ' +
    'profile until it passes (`resolved`); notifications tells the user.',
  payload: z.strictObject({
    userId: Uuidv7,
    requestId: Uuidv7,
    status: z.enum(['open', 'in_review', 'passed', 'failed', 'expired']),
    dueAt: Timestamp,
    at: Timestamp,
  }),
});

export const appealDecided = defineEvent({
  name: 'appeal.decided.v1',
  producer: 'safety',
  description:
    'Phase 15A (ADR 0035): a ban appeal was decided. An overturned ban is lifted (user.unbanned.v1 ' +
    'follows); identity emails nothing (the student signs in again).',
  payload: z.strictObject({
    appealId: Uuidv7,
    userId: Uuidv7,
    banId: Uuidv7,
    decision: z.enum(['upheld', 'overturned']),
    decidedAt: Timestamp,
  }),
});

export const reportSlaAlert = defineEvent({
  name: 'report.sla_alert.v1',
  producer: 'safety',
  description:
    'Phase 15A (ADR 0033): a priority case needs attention (NCII at 1 h if not yet disabled ' +
    'or reviewed; other priority cases at 12 and 20 h). Notifications emails the staff alert ' +
    'address (ids and category only).',
  payload: z.strictObject({
    reportId: Uuidv7,
    priority: ReportPriority,
    category: ReportCategory,
    hoursOpen: z.int().min(0),
    dueAt: Timestamp,
    contentDisabled: z.boolean(),
  }),
});

export const safetyEvents = [
  reportSlaAlert,
  reportContentDisabled,
  userWarned,
  verificationRequested,
  appealDecided,
  userBlocked,
  reportCreated,
  userBanned,
  userUnbanned,
  featureRestricted,
  featureRestrictionLifted,
  verificationDecided,
  verificationFacePassed,
  verificationStudentConfirmed,
];
