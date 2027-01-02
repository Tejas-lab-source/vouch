// @ts-check
import { z } from 'zod';
import {
  ContentReportCategory,
  ContentTargetType,
  ReportCategory,
  ReportContext,
  ReportPriority,
  ReportReason,
} from '../common/codes.js';
import { Message, PhotoUrls, ProfileCard } from '../common/entities.js';
import { Discoverability } from '../common/search.js';
import {
  AuditEntryId,
  BanId,
  CollegeId,
  PhotoId,
  PublicUserId,
  RadarAreaId,
  ReportId,
  RestrictionId,
  ReviewId,
  Timestamp,
  Uuidv7,
} from '../common/ids.js';
import { Cursor, page, PageQuery } from '../common/pagination.js';
import { RestrictableFeature } from '../common/radar.js';
import { RadarArea, RadarAreaCell } from './radar.js';
import { CampusId } from './campus.js';
import { ClubCategory, ClubPost, ShownLink } from './clubs.js';
import { Flag, FlagKey, FlagRule } from '../config/index.js';
import { defineEndpoint, EmptyBody } from './endpoint.js';

/**
 * Admin routes. Every route needs an admin token (separate audience claim), MFA and, when
 * configured, an allowlisted IP. Every action writes one `admin.audit_log` entry. Admin
 * accounts and their TOTP enrolment are created only by the `admin:create` script (Phase 10).
 */

const ReportStatus = z.enum(['open', 'actioned', 'dismissed']);

/** A report in the moderation queue. */
export const ReportSummary = z.strictObject({
  reportId: ReportId,
  status: ReportStatus,
  context: ReportContext,
  reason: ReportReason,
  reporterId: PublicUserId,
  targetId: PublicUserId,
  createdAt: Timestamp,
  closedAt: Timestamp.nullable(),
  // Phase 15A (ADR 0033)
  category: ReportCategory.optional(),
  priority: ReportPriority.optional(),
  slaDueAt: Timestamp.nullable().optional().describe('When it must be actioned by.'),
  contentDisabledAt: Timestamp.nullable()
    .optional()
    .describe('When the reported content was disabled automatically (NCII: disable first).'),
  restoredAt: Timestamp.nullable().optional(),
  via: z.enum(['app', 'public_form', 'chat_scan', 'profile_scan']).optional(),
  burst: z.boolean().optional().describe('Part of a burst of linked reports (possible brigading).'),
});

/** The evidence snapshot taken when the report was made. */
export const ReportEvidence = z.strictObject({
  card: ProfileCard.nullable(),
  messages: z.array(Message).max(20).describe('Last 20 messages, for chat reports only.'),
  note: z.string().max(500).nullable(),
});

export const ReportDetail = z.strictObject({
  ...ReportSummary.shape,
  evidence: ReportEvidence,
  priorReportsAgainstTarget: z.int().min(0),
});

export const listReports = defineEndpoint({
  id: 'adminListReports',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/reports',
  auth: 'admin',
  summary: 'Moderation queue, oldest first, filtered by status.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: ReportStatus.default('open'),
    priority: z
      .enum(['ncii', 'urgent', 'priority', 'any_priority'])
      .optional()
      .describe('Phase 15A: only priority cases, most urgent deadline first.'),
  }),
  response: { status: 200, schema: page(ReportSummary) },
});

export const getReport = defineEndpoint({
  id: 'adminGetReport',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/reports/{id}',
  auth: 'admin',
  summary: 'One report with its evidence snapshot (the only way staff can read chat).',
  params: z.strictObject({ id: ReportId }),
  response: { status: 200, schema: ReportDetail },
  errors: ['NOT_FOUND'],
});

export const actOnReport = defineEndpoint({
  id: 'adminActOnReport',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/reports/{id}/actions',
  auth: 'admin',
  summary: 'Resolve a report: dismiss, warn, hide, unhide or ban the target.',
  params: z.strictObject({ id: ReportId }),
  body: z
    .strictObject({
      action: z.enum([
        'dismiss',
        'warn',
        'hide',
        'unhide',
        'ban',
        // Phase 15A: undo an automatic disable (the reporter is marked; ADR 0033), and ask the
        // reported user for a live face check (ADR 0035).
        'restore',
        'request_verification',
      ]),
      note: z.string().min(1).max(500),
      banExpiresAt: Timestamp.optional().describe('Only for `ban`; omit for a permanent ban.'),
    })
    .refine(
      (body) => body.action === 'ban' || body.banExpiresAt === undefined,
      'banExpiresAt is only for ban',
    ),
  response: { status: 200, schema: ReportDetail },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

/** A photo flagged by the moderation provider. */
export const PhotoReviewItem = z.strictObject({
  photoId: PhotoId,
  userId: PublicUserId,
  urls: PhotoUrls,
  reasons: z.array(z.string().max(100)).max(20),
  flaggedAt: Timestamp,
});

export const listPhotoReviews = defineEndpoint({
  id: 'adminListPhotoReviews',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/photo-reviews',
  auth: 'admin',
  summary: 'Photos waiting for a human decision.',
  query: PageQuery,
  response: { status: 200, schema: page(PhotoReviewItem) },
});

export const decidePhoto = defineEndpoint({
  id: 'adminDecidePhoto',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/photo-reviews/{id}/decision',
  auth: 'admin',
  summary: 'Approve or reject a flagged photo.',
  params: z.strictObject({ id: PhotoId }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().max(500).optional(),
  }),
  response: {
    status: 200,
    schema: z.strictObject({ photoId: PhotoId, status: z.enum(['approved', 'rejected']) }),
  },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

const ReviewStatus = z.enum(['pending', 'approved', 'rejected']);

/** An ID-card fallback verification request. */
export const VerificationReview = z.strictObject({
  reviewId: ReviewId,
  userId: PublicUserId,
  status: ReviewStatus,
  idImageUrl: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .describe(
      'Short-lived signed URL; null after the image is deleted (30 days after the decision).',
    ),
  selfieImageUrl: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .optional()
    .describe('Phase 10: the selfie, compared with the ID photo; same lifetime as idImageUrl.'),
  submittedAt: Timestamp,
  decidedAt: Timestamp.nullable(),
  // Phase 15A (ADR 0032): Path 2 reviews. Images are encrypted: fetch each with
  // adminGetVerificationImage (every view is logged).
  path: z
    .enum(['id_card', 'path2', 'face', 'face_upgrade'])
    .optional()
    .describe(
      'Phase 30 (ADR 0140): `face` is a face sign-up held for a person (see reviewReason); ' +
        '`face_upgrade` is a face account sending its student ID.',
    ),
  reviewReason: z
    .enum(['duplicate', 'banned_face', 'under_age', 'age_unavailable'])
    .nullable()
    .optional()
    .describe(
      'Phase 30: why a face sign-up was held for a person. Staff only: never shown to the user.',
    ),
  claimedCollegeId: Uuidv7.nullable()
    .optional()
    .describe(
      'Phase 30: the college a face account claimed (never shown as fact). For `face_upgrade`, ' +
        'the moderator confirms it, or picks the college the ID shows, when approving.',
    ),
  confirmedCollegeId: Uuidv7.nullable()
    .optional()
    .describe('Phase 30: the college the moderator confirmed on approving a `face_upgrade`.'),
  claimedCollegeName: z
    .string()
    .max(200)
    .nullable()
    .optional()
    .describe('Phase 30: the name of `claimedCollegeId`, for the moderator.'),
  confirmCollege: z
    .boolean()
    .optional()
    .describe(
      'Phase 30: true for a pending `face_upgrade`, whose approval needs `confirmedCollegeId` ' +
        '(the admin app shows the college picker instead of the plain Approve button).',
    ),
  images: z
    .array(z.enum(['id_front', 'id_back', 'selfie', 'reference', 'liveness']))
    .optional()
    .describe('Which encrypted images this review still has.'),
  faceMatch: z.number().min(0).max(100).nullable().optional(),
  livenessConfidence: z.number().min(0).max(100).nullable().optional(),
  phoneVerified: z.boolean().optional(),
  stated: z
    .strictObject({
      collegeName: z.string().max(200).nullable(),
      gradYear: z.int().nullable(),
      age: z.int().nullable(),
    })
    .optional()
    .describe('What the student said at sign-up, to check against the ID card.'),
  possibleDuplicates: z
    .array(
      z.strictObject({
        userId: PublicUserId.nullable().describe('Null when the account is gone.'),
        similarity: z.number().min(0).max(100),
        banned: z.boolean(),
      }),
    )
    .optional()
    .describe('Other accounts with the same face (one face, one account; banned faces).'),
  possibleBanEvasion: z
    .boolean()
    .optional()
    .describe(
      'Phase 15A: a same-face account has an active ban. Never rejected automatically (twins, ' +
        'false matches); approval needs `overrideBanEvasion` with a written reason (audited).',
    ),
  banEvasionOverride: z
    .strictObject({ reason: z.string().max(500), at: Timestamp })
    .nullable()
    .optional()
    .describe('The override a moderator gave, if any.'),
});

export const getVerificationImage = defineEndpoint({
  id: 'adminGetVerificationImage',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/verification-reviews/{id}/images/{kind}',
  auth: 'admin',
  summary: 'Phase 15A: one decrypted verification image, for the moderator. Logged.',
  description:
    'Each view writes `platform.pii_access_log` (purpose `verification_review`) and the audit log.',
  params: z.strictObject({
    id: ReviewId,
    kind: z.enum(['id_front', 'id_back', 'selfie', 'reference', 'liveness']),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      base64: z.string().max(16_000_000),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const listVerificationReviews = defineEndpoint({
  id: 'adminListVerificationReviews',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/verification-reviews',
  auth: 'admin',
  summary: 'ID-card fallback queue, oldest first.',
  query: z.strictObject({ ...PageQuery.shape, status: ReviewStatus.default('pending') }),
  response: { status: 200, schema: page(VerificationReview) },
});

/**
 * Phase 30 (ADR 0140, correction A3): the colleges a moderator can confirm when approving a face
 * account's student ID.
 */
export const listVerificationColleges = defineEndpoint({
  id: 'adminListVerificationColleges',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/verification-colleges',
  auth: 'admin',
  summary: 'Phase 30: active colleges, for confirming the college a student ID shows (moderator).',
  response: {
    status: 200,
    schema: z.strictObject({
      items: z.array(z.strictObject({ id: Uuidv7, name: z.string().min(1).max(200) })).max(2000),
    }),
  },
});

/**
 * Phase 30 (ADR 0140, owner fix 1): automatically approved face sign-ups whose face template
 * failed every retry. The account stays pending ("checking") until the template is saved.
 */
export const listFaceTemplateFailures = defineEndpoint({
  id: 'adminListFaceTemplateFailures',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/face-templates/failed',
  auth: 'admin',
  summary: 'Phase 30: face templates that failed every retry (moderator; no images).',
  response: {
    status: 200,
    schema: z.strictObject({
      items: z
        .array(
          z.strictObject({
            faceCheckId: Uuidv7,
            userPublicId: z.string().min(1).max(64).nullable(),
            attempts: z.number().int().min(0),
            error: z.string().max(200).nullable(),
            approvedAt: z.string().datetime({ offset: true }),
          }),
        )
        .max(200),
    }),
  },
});

export const retryFaceTemplate = defineEndpoint({
  id: 'adminRetryFaceTemplate',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/face-templates/{id}/retry',
  auth: 'admin',
  summary: 'Phase 30: try a failed face template again (moderator, audited). Safe to repeat.',
  description:
    'Saves the template now (then the usual retries). `saved`: the account is activated; ' +
    '`review`: another account with this face exists, so a person decides; `pending`: it failed ' +
    'again and will be retried.',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({ status: z.enum(['saved', 'review', 'pending', 'failed']) }),
  },
});

export const decideVerification = defineEndpoint({
  id: 'adminDecideVerification',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/verification-reviews/{id}/decision',
  auth: 'admin',
  summary: 'Approve (activates the user) or reject an ID-card verification.',
  description:
    'Phase 15A: a review marked `possibleBanEvasion` is approved only with ' +
    '`overrideBanEvasion: true` and a written `reason` (audited); it is never rejected ' +
    'automatically. Phase 30: approving a `face_upgrade` review (a face-verified account adding ' +
    'its student ID) needs `confirmedCollegeId`, the college the ID shows; when it differs from ' +
    'the claimed college the account is corrected (audited) before the student features unlock.',
  params: z.strictObject({ id: ReviewId }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().max(500).optional(),
    overrideBanEvasion: z.literal(true).optional(),
    confirmedCollegeId: Uuidv7.optional(),
  }),
  response: { status: 200, schema: VerificationReview },
  errors: ['NOT_FOUND', 'CONFLICT', 'BAN_EVASION_OVERRIDE_REQUIRED'],
});

/** A ban, as shown to staff. */
export const Ban = z.strictObject({
  banId: BanId,
  userId: PublicUserId,
  reason: z.string().min(1).max(500),
  createdAt: Timestamp,
  expiresAt: Timestamp.nullable(),
  liftedAt: Timestamp.nullable(),
});

/** What staff see when looking a user up by public id. */
export const AdminUserView = z.strictObject({
  userId: PublicUserId,
  status: z.enum(['pending', 'pending_review', 'active', 'banned', 'deleted']),
  profileStatus: z.enum(['pending', 'active', 'hidden']).nullable(),
  profileVisibility: z
    .strictObject({
      mode: z.enum(['public', 'private']).nullable(),
      visibleFields: z.array(z.string().max(40)).max(20),
      coverChosen: z.boolean(),
    })
    .nullable()
    .optional()
    .describe('Phase 20: the profile’s mode and preview fields (staff always see everything).'),
  searchDiscoverability: Discoverability.nullable()
    .optional()
    .describe('Phase 21: who may find the person in Search (null until they choose).'),
  discovery: z
    .strictObject({
      homeCluster: z.string().max(200).nullable(),
      discoveryCluster: z.string().max(200).nullable(),
      collegeFilter: z.enum(['my_college', 'all_colleges']),
      collegeVisibility: z.enum(['my_college', 'all_colleges']),
      activatedAt: Timestamp.nullable(),
    })
    .optional()
    .describe(
      'Phase 24: home and discovery cluster names (null discovery = home), the college filter ' +
        'and visibility, and when the profile first went live. Never a count.',
    ),
  collegeName: z.string().min(1).max(200),
  verificationMethod: z
    .enum(['college_email', 'id_card', 'face'])
    .optional()
    .describe('Phase 31: how the account joined.'),
  phoneVerified: z
    .boolean()
    .optional()
    .describe(
      'Phase 31 (ADR 0144): false for a face account made without the phone step; features ' +
        'that need a verified phone still ask for one.',
    ),
  createdAt: Timestamp,
  reportsReceived: z.int().min(0),
  activeBan: Ban.nullable(),
});

export const getUser = defineEndpoint({
  id: 'adminGetUser',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/users/{userId}',
  auth: 'admin',
  summary: 'Look a user up by public id.',
  params: z.strictObject({ userId: PublicUserId }),
  response: { status: 200, schema: AdminUserView },
  errors: ['NOT_FOUND'],
});

export const listBans = defineEndpoint({
  id: 'adminListBans',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/bans',
  auth: 'admin',
  summary: 'List bans, newest first.',
  query: z.strictObject({ ...PageQuery.shape, active: z.stringbool().default(true) }),
  response: { status: 200, schema: page(Ban) },
});

export const createBan = defineEndpoint({
  id: 'adminCreateBan',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/bans',
  auth: 'admin',
  summary: 'Ban a user directly (outside a report). Emits user.banned.v1.',
  body: z.strictObject({
    userId: PublicUserId,
    reason: z.string().min(1).max(500),
    expiresAt: Timestamp.optional(),
  }),
  response: { status: 201, schema: Ban },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const liftBan = defineEndpoint({
  id: 'adminLiftBan',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/bans/{id}/lift',
  auth: 'admin',
  summary: 'Lift a ban. Idempotent on the ban id.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: BanId }),
  body: EmptyBody,
  response: { status: 200, schema: Ban },
  errors: ['NOT_FOUND'],
});

/**
 * A feature restriction (Phase 18, ADR 0069). `review` is `pending` for an automatic restriction
 * until a moderator keeps or lifts it, `not_needed` for one a staff member made.
 */
export const FeatureRestriction = z.strictObject({
  restrictionId: RestrictionId,
  userId: PublicUserId,
  feature: RestrictableFeature,
  source: z.enum(['admin', 'auto']),
  trigger: z.enum(['admin', 'reports', 'anomaly', 'blocked_posts']),
  reason: z.string().min(1).max(500),
  createdAt: Timestamp,
  expiresAt: Timestamp.nullable(),
  liftedAt: Timestamp.nullable(),
  review: z.enum(['not_needed', 'pending', 'kept', 'lifted']),
  reviewedAt: Timestamp.nullable(),
});

/** The reports behind an automatic restriction, with the weight each one counted for. */
export const RestrictionReport = z.strictObject({
  reportId: ReportId,
  reason: z.string().min(1).max(60),
  createdAt: Timestamp,
  weight: z.number().min(0).max(1),
});

export const FeatureRestrictionDetail = z.strictObject({
  ...FeatureRestriction.shape,
  reports: z.array(RestrictionReport).max(50),
  anomalyCount: z.int().min(0).nullable().describe('Discarded pings, for an anomaly restriction.'),
});

export const listRestrictions = defineEndpoint({
  id: 'adminListRestrictions',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/restrictions',
  auth: 'admin',
  summary: 'Phase 18: feature restrictions, newest first (the review queue is `review=pending`).',
  query: z.strictObject({
    ...PageQuery.shape,
    active: z.stringbool().default(true),
    review: z.enum(['pending', 'any']).default('any'),
    feature: RestrictableFeature.optional().describe(
      'Phase 19: only restrictions of this feature.',
    ),
  }),
  response: { status: 200, schema: page(FeatureRestriction) },
});

export const getRestriction = defineEndpoint({
  id: 'adminGetRestriction',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/restrictions/{id}',
  auth: 'admin',
  summary: 'Phase 18: one restriction with the reports behind it.',
  params: z.strictObject({ id: RestrictionId }),
  response: { status: 200, schema: FeatureRestrictionDetail },
  errors: ['NOT_FOUND'],
});

export const createRestriction = defineEndpoint({
  id: 'adminCreateRestriction',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/restrictions',
  auth: 'admin',
  summary: 'Phase 18: restrict a user from a feature. Emits feature.restricted.v1. Audited.',
  body: z.strictObject({
    userId: PublicUserId,
    feature: RestrictableFeature,
    reason: z.string().min(1).max(500),
    expiresAt: Timestamp.optional(),
  }),
  response: { status: 201, schema: FeatureRestriction },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const liftRestriction = defineEndpoint({
  id: 'adminLiftRestriction',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/restrictions/{id}/lift',
  auth: 'admin',
  summary: 'Phase 18: lift a restriction. Idempotent on the id. Audited.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: RestrictionId }),
  body: EmptyBody,
  response: { status: 200, schema: FeatureRestriction },
  errors: ['NOT_FOUND'],
});

export const reviewRestriction = defineEndpoint({
  id: 'adminReviewRestriction',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/restrictions/{id}/review',
  auth: 'admin',
  summary: 'Phase 18: keep an automatic restriction after review (lifting uses the lift route).',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: RestrictionId }),
  body: z.strictObject({ decision: z.literal('keep') }),
  response: { status: 200, schema: FeatureRestriction },
  errors: ['NOT_FOUND'],
});

/** One audit log entry (read-only). */
export const AuditEntry = z.strictObject({
  id: AuditEntryId,
  actorName: z.string().min(1).max(100),
  action: z
    .string()
    .regex(/^[a-z][a-z_.]{2,79}$/)
    .describe('Dotted action name, for example report.dismiss.'),
  targetType: z.string().min(1).max(40),
  targetId: z.string().min(1).max(64),
  details: z.record(z.string(), z.unknown()).describe('Action-specific; never contains PII.'),
  createdAt: Timestamp,
});

export const listAuditLog = defineEndpoint({
  id: 'adminListAuditLog',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/audit-log',
  auth: 'admin',
  summary: 'Read the audit log, newest first.',
  query: z.strictObject({
    cursor: Cursor.optional(),
    limit: PageQuery.shape.limit,
    targetType: z.string().min(1).max(40).optional(),
    targetId: z.string().min(1).max(64).optional(),
  }),
  response: { status: 200, schema: page(AuditEntry) },
});

export const listFlags = defineEndpoint({
  id: 'adminListFlags',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/flags',
  auth: 'admin',
  summary: 'List every feature flag with its rules.',
  response: { status: 200, schema: z.strictObject({ items: z.array(Flag) }) },
});

/**
 * Phase 30 (ADR 0138, owner correction A1): whether new phone + face sign-ups are available and,
 * if not, why. The `auth.face_signup.v1` flag alone never turns them on.
 */
export const getFaceSignupStatus = defineEndpoint({
  id: 'adminGetFaceSignupStatus',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/face-signup',
  auth: 'admin',
  summary:
    'Is face sign-up available, does it need a phone, and what blocks it (flag, SMS, face, app version)?',
  response: {
    status: 200,
    schema: z.strictObject({
      available: z.boolean(),
      blocks: z.array(
        z.enum([
          'flag_off',
          'sms_off',
          'face_off',
          'app_version',
          'privacy_notice',
          // Upload fix (ADR 0146): production has no R2_PRIVATE_BUCKET for verification images.
          'private_bucket',
        ]),
      ),
      phoneRequired: z
        .boolean()
        .optional()
        .describe(
          'Phase 31 (ADR 0144): FACE_SIGNUP_PHONE_REQUIRED. False: sign-up starts at the email, ' +
            'SMS is not needed and no SMS is sent.',
        ),
      minAppVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    }),
  },
});

export const putFlag = defineEndpoint({
  id: 'adminPutFlag',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/flags/{key}',
  auth: 'admin',
  summary: 'Create or replace a flag. Connected clients receive `config.changed`.',
  params: z.strictObject({ key: FlagKey }),
  body: z.strictObject({ enabled: z.boolean(), rules: z.array(FlagRule).max(20) }),
  response: { status: 200, schema: Flag },
});

/** Phase 33, Stage 6: one college's opening date (null: open, as before). */
export const CollegeOpening = z.strictObject({
  id: CollegeId.describe('The college.'),
  name: z.string().min(1).max(200),
  opensAt: Timestamp.nullable(),
  members: z.int().min(0).describe('Active accounts at the college (who would wait).'),
});

export const listCollegeOpenings = defineEndpoint({
  id: 'adminListCollegeOpenings',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/college-openings',
  auth: 'admin',
  summary: 'Every active college with its opening date (Phase 33).',
  response: { status: 200, schema: z.strictObject({ items: z.array(CollegeOpening) }) },
});

export const putCollegeOpening = defineEndpoint({
  id: 'adminPutCollegeOpening',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/college-openings/{id}',
  auth: 'admin',
  summary: 'Set or clear a college’s opening date (Phase 33). Audited.',
  description:
    'Until the date passes, members of the college can sign up and edit their profile, but ' +
    'Discover and swiping answer FEATURE_DISABLED (reason `not_open_yet`). No account is made ' +
    'inactive. `opensAt: null` opens the college now. Reaches every server within 30 seconds; ' +
    'connected clients receive `config.changed`.',
  params: z.strictObject({ id: CollegeId }),
  body: z.strictObject({ opensAt: Timestamp.nullable() }),
  response: { status: 200, schema: CollegeOpening },
  errors: ['NOT_FOUND'],
});

export const adminLogin = defineEndpoint({
  id: 'adminLogin',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/auth/login',
  auth: 'public',
  summary: 'Sign in with email, password and a TOTP code; returns an admin access token.',
  description:
    'Every failure answers the same UNAUTHENTICATED, whichever factor was wrong. Rate-limited ' +
    'per email and per IP. A TOTP code is accepted once. Honours ADMIN_IP_ALLOWLIST.',
  body: z.strictObject({
    email: z.email().max(254),
    password: z.string().min(1).max(200),
    totp: z.string().regex(/^[0-9]{6}$/),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      accessToken: z.string().min(1).describe('EdDSA JWT, audience vouch:admin, amr mfa.'),
      expiresAt: Timestamp,
      admin: z.strictObject({
        displayName: z.string().min(1).max(100),
        role: z.enum(['moderator', 'admin']),
      }),
    }),
  },
  errors: ['UNAUTHENTICATED', 'IP_NOT_ALLOWED'],
});

export const adminLogout = defineEndpoint({
  id: 'adminLogout',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/auth/logout',
  auth: 'admin',
  summary: 'Sign out: revokes this admin session at once (Phase 14).',
  description:
    'Every admin request checks its session, so the token stops working immediately. ' +
    'Idempotent: signing out a revoked session returns the same result.',
  body: EmptyBody,
  response: { status: 200, schema: z.strictObject({ loggedOut: z.literal(true) }) },
});

/** A field shown in a panel list or detail view. */
const PanelFieldPath = z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/);
const PanelField = z.strictObject({
  field: PanelFieldPath,
  label: z.string().min(1).max(60),
  kind: z
    .enum(['text', 'timestamp', 'status', 'user', 'image', 'json', 'link', 'clubLogo'])
    .default('text')
    .describe(
      '`link` (Phase 26): an https URL shown as a link that opens in a new tab. ' +
        '`clubLogo` (Phase 26 follow-up): the club logo, or its generated placeholder ' +
        "(initials on the category colour) from the row's `name` and `category`.",
    ),
  plainWhen: z
    .array(
      z.strictObject({
        field: PanelFieldPath,
        equals: z.string().max(200),
        text: z.string().min(1).max(60).optional().describe('Shown instead of the value.'),
      }),
    )
    .max(4)
    .optional()
    .describe(
      'Phase 26: rows where `field` equals `equals` show the value as plain text (or `text`), ' +
        'never as a link. The first match wins.',
    ),
});

/** An action button; `endpoint` names the operationId the admin app calls. */
const PanelAction = z.strictObject({
  id: z.string().regex(/^[a-z][a-z_]{1,39}$/),
  label: z.string().min(1).max(60),
  endpoint: z.string().regex(/^admin[A-Z][A-Za-z]{1,79}$/),
  body: z.record(z.string(), z.unknown()).default({}).describe('Fixed body fields.'),
  needsNote: z.boolean().default(false),
  confirm: z.boolean().default(false),
  danger: z.boolean().default(false),
  // Phase 15A: an action only for some rows, an explicit tick, and the body field of the note.
  showWhen: z
    .strictObject({ field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/), equals: z.boolean() })
    .optional()
    .describe('Shown only on rows where this field equals the value.'),
  hideWhen: z
    .strictObject({ field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/), equals: z.boolean() })
    .optional()
    .describe(
      'Phase 30: hidden on rows where this field equals the value (checked with showWhen).',
    ),
  acknowledge: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('A checkbox the staff member must tick before the action runs.'),
  noteField: z.enum(['note', 'reason']).default('note').describe('The body field of the note.'),
});

const FieldName = z.string().regex(/^[a-z][A-Za-z]{0,39}$/);

/** A field of a panel form: one field of the endpoint's body. */
const PanelFormField = z.strictObject({
  name: FieldName.describe('The body field this sets.'),
  label: z.string().min(1).max(80),
  type: z.enum(['text', 'select', 'checkbox']).default('text'),
  required: z.boolean().default(true),
  maxLength: z.int().min(1).max(500).optional(),
  options: z
    .array(z.strictObject({ value: z.string().min(1).max(60), label: z.string().min(1).max(80) }))
    .max(40)
    .optional()
    .describe('For a select: fixed choices.'),
  optionsFrom: z
    .strictObject({
      endpoint: z.string().regex(/^admin[A-Z][A-Za-z]{1,79}$/),
      valueField: FieldName,
      labelField: FieldName,
    })
    .optional()
    .describe('For a select: choices read from a list endpoint (its `items`).'),
  from: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/)
    .optional()
    .describe('For a row form: the row field that fills this field first.'),
  default: z.union([z.string().max(200), z.boolean()]).optional(),
  list: z
    .literal('|')
    .optional()
    .describe('A text field holding a list: it is sent as the items split at "|" (trimmed).'),
});

/**
 * Phase 19 follow-up: a form that creates or edits something through an admin endpoint, so staff
 * do not need the API. `target: 'row'` forms act on a list row (its id is the `{id}` path parameter
 * and its fields can fill the form); `idField` names a body field filled with a new UUIDv7 (the
 * idempotency id of a create, or the new version of an edited item). Every change is audited by
 * the endpoint, and the form shows the audit entry afterwards.
 */
const PanelForm = z.strictObject({
  id: z.string().regex(/^[a-z][a-z_]{1,39}$/),
  label: z.string().min(1).max(60),
  endpoint: z.string().regex(/^admin[A-Z][A-Za-z]{1,79}$/),
  target: z.enum(['panel', 'row']).default('panel'),
  idField: FieldName.optional(),
  body: z.record(z.string(), z.unknown()).default({}).describe('Fixed body fields.'),
  fields: z.array(PanelFormField).min(1).max(12),
  showWhen: z
    .strictObject({ field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/), equals: z.boolean() })
    .optional()
    .describe('Phase 30: a row form shown only on rows where this field equals the value.'),
  hideWhen: z
    .strictObject({ field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/), equals: z.boolean() })
    .optional()
    .describe('Phase 30: a row form hidden on rows where this field equals the value.'),
});

/** One admin panel, declared by a module manifest (`admin.panels`) and rendered generically. */
export const AdminPanel = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9.-]{1,59}$/),
  module: z.string().min(1).max(40),
  title: z.string().min(1).max(60),
  roles: z.array(z.enum(['moderator', 'admin'])).min(1),
  list: z.strictObject({
    endpoint: z.string().regex(/^admin[A-Z][A-Za-z]{1,79}$/),
    columns: z.array(PanelField).min(1).max(16),
    query: z
      .record(z.string().regex(/^[a-z][A-Za-z]{0,39}$/), z.string().max(60))
      .optional()
      .describe('Phase 15A: fixed query parameters for the list (e.g. only priority cases).'),
    alert: z
      .strictObject({
        field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9.]{0,79}$/),
        label: z.string().min(1).max(120),
      })
      .optional()
      .describe('Phase 15A: rows where this field is true are marked at the top of the view.'),
  }),
  detail: z
    .strictObject({
      endpoint: z.string().regex(/^admin[A-Z][A-Za-z]{1,79}$/),
      fields: z.array(PanelField).min(1).max(40),
    })
    .nullable(),
  actions: z.array(PanelAction).max(12),
  forms: z.array(PanelForm).max(8).default([]),
});

export const listPanels = defineEndpoint({
  id: 'adminListPanels',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/panels',
  auth: 'admin',
  summary: 'The admin panels this admin may use, from every module’s manifest.',
  response: { status: 200, schema: z.strictObject({ items: z.array(AdminPanel) }) },
});

/** An account deletion whose erasure has not finished everywhere. */
export const OverdueDeletion = z.strictObject({
  userId: PublicUserId,
  deletedAt: Timestamp,
  pendingConsumers: z.array(z.string().min(1).max(100)).min(1),
});

export const listOverdueDeletions = defineEndpoint({
  id: 'adminListOverdueDeletions',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/deletions/overdue',
  auth: 'admin',
  summary: 'Account deletions that a module has not finished erasing within 24 hours.',
  response: { status: 200, schema: z.strictObject({ items: z.array(OverdueDeletion).max(500) }) },
});

export const unblockUsers = defineEndpoint({
  id: 'adminUnblock',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/users/{userId}/unblock',
  auth: 'admin',
  summary: 'Remove the block userId placed on otherUserId (for example one made in error).',
  idempotency: 'body',
  idempotencyField: 'otherUserId',
  params: z.strictObject({ userId: PublicUserId }),
  body: z.strictObject({ otherUserId: PublicUserId, note: z.string().min(1).max(500) }),
  response: { status: 200, schema: z.strictObject({ unblocked: z.boolean() }) },
  errors: ['NOT_FOUND'],
});

// --- Phase 15A, Stage 4: appeals, chat flags, verification requests ----------------------

const Appeal = z.strictObject({
  appealId: Uuidv7,
  userId: PublicUserId,
  banReason: z.string().max(500),
  statement: z.string().max(2000),
  status: z.enum(['pending', 'upheld', 'overturned']),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const listAppeals = defineEndpoint({
  id: 'adminListAppeals',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/appeals',
  auth: 'admin',
  summary: 'Phase 15A: ban appeals, oldest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['pending', 'upheld', 'overturned']).default('pending'),
  }),
  response: { status: 200, schema: page(Appeal) },
});

export const decideAppeal = defineEndpoint({
  id: 'adminDecideAppeal',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/appeals/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15A: uphold the ban, or overturn it (lifts the ban; face templates are deleted).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['upheld', 'overturned']),
    note: z.string().min(1).max(500),
  }),
  response: { status: 200, schema: Appeal },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

const ChatFlag = z.strictObject({
  flagId: Uuidv7,
  ruleId: z.string().max(40),
  ruleVersion: z.int().min(1),
  severity: z.enum(['review', 'priority']),
  senderId: PublicUserId,
  context: z
    .array(
      z.strictObject({
        seq: z.int().min(1),
        fromFlaggedSender: z.boolean(),
        body: z.string().max(4000),
        createdAt: Timestamp,
      }),
    )
    .max(6),
  status: z.enum(['open', 'confirmed', 'dismissed']),
  createdAt: Timestamp,
});

export const listChatFlags = defineEndpoint({
  id: 'adminListChatFlags',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/chat-flags',
  auth: 'admin',
  summary: 'Phase 15A: messages flagged by the chat-scanning rules, with 5 messages of context.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['open', 'confirmed', 'dismissed']).default('open'),
  }),
  response: { status: 200, schema: page(ChatFlag) },
});

export const decideChatFlag = defineEndpoint({
  id: 'adminDecideChatFlag',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/chat-flags/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15A: confirm (files a report for follow-up) or dismiss a chat flag.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ decision: z.enum(['confirmed', 'dismissed']) }),
  response: { status: 200, schema: ChatFlag },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const chatRulePrecision = defineEndpoint({
  id: 'adminChatRulePrecision',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/chat-rules',
  auth: 'admin',
  summary: 'Phase 15A: each chat-scanning rule and how often moderators confirmed it.',
  response: {
    status: 200,
    schema: page(
      z.strictObject({
        key: z.string().max(60),
        ruleId: z.string().max(40),
        ruleVersion: z.int().min(1),
        confirmed: z.int().min(0),
        dismissed: z.int().min(0),
        open: z.int().min(0),
        precision: z.number().min(0).max(1).nullable().describe('confirmed / decided'),
      }),
    ),
  },
});

const RequestStatus = z.enum(['open', 'in_review', 'passed', 'failed', 'expired']);

const VerificationRequest = z.strictObject({
  requestId: Uuidv7,
  userId: PublicUserId,
  reason: z.string().max(500),
  status: RequestStatus.describe(
    '`in_review`: a Path 1 account passed the live check; a moderator compares the frame with ' +
      'the profile photos by eye and decides.',
  ),
  dueAt: Timestamp,
  createdAt: Timestamp,
  matchPath: z
    .enum(['path1', 'path2'])
    .nullable()
    .optional()
    .describe(
      'path2: matched automatically against the sealed reference photo. path1: a moderator ' +
        'decides. Never matched against the profile photos.',
    ),
  images: z
    .array(z.enum(['liveness']))
    .optional()
    .describe('The sealed best frame, while in review (adminGetVerificationRequestImage).'),
  profilePhotoUrls: z
    .array(z.url({ protocol: /^https?$/ }))
    .max(10)
    .optional()
    .describe('For the moderator to compare by eye. A photo without a face is never a failure.'),
  possibleBanEvasion: z
    .boolean()
    .optional()
    .describe('The live face matches an account with an active ban: passing needs the override.'),
  decidedAt: Timestamp.nullable().optional(),
});

export const listVerificationRequests = defineEndpoint({
  id: 'adminListVerificationRequests',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/verification-requests',
  auth: 'admin',
  summary: 'Phase 15A: requests for a live face check sent to users, newest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: RequestStatus.default('open'),
  }),
  response: { status: 200, schema: page(VerificationRequest) },
});

export const getVerificationRequestImage = defineEndpoint({
  id: 'adminGetVerificationRequestImage',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/verification-requests/{id}/image',
  auth: 'admin',
  summary: 'Phase 15A: the sealed best frame of a face check in review, decrypted. Logged.',
  description:
    'Each view writes `platform.pii_access_log` (purpose `verification_review`) and the audit log.',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      base64: z.string().max(16_000_000),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const decideVerificationRequest = defineEndpoint({
  id: 'adminDecideVerificationRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/verification-requests/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15A: pass or fail a Path 1 face check after comparing it by eye (ADR 0035).',
  description:
    'Pass lifts the hide; fail keeps the profile hidden. The frame is deleted either way. A ' +
    'missing face in the profile photos is never a reason to fail. A possible ban evasion is ' +
    'passed only with `overrideBanEvasion: true` and the reason in `note` (audited).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['pass', 'fail']),
    note: z.string().trim().min(1).max(500),
    overrideBanEvasion: z.literal(true).optional(),
  }),
  response: { status: 200, schema: VerificationRequest },
  errors: ['NOT_FOUND', 'CONFLICT', 'BAN_EVASION_OVERRIDE_REQUIRED'],
});

// --- Phase 15B: reports on posts and clubs (ADR 0041) ---------------------------------------

const ContentReport = z.strictObject({
  reportId: ReportId,
  status: z.enum(['open', 'actioned', 'dismissed']),
  targetType: ContentTargetType,
  targetId: Uuidv7.describe('The post or club id (no person: posters are anonymous).'),
  category: ContentReportCategory,
  priority: ReportPriority,
  slaDueAt: Timestamp.nullable(),
  contentDisabledAt: Timestamp.nullable(),
  restoredAt: Timestamp.nullable(),
  burst: z.boolean(),
  reporterId: PublicUserId,
  note: z.string().max(500).nullable(),
  snapshot: z.record(z.string(), z.unknown()).describe('The content as it was when reported.'),
  resolution: z.enum(['dismiss', 'restore', 'hide', 'remove']).nullable(),
  createdAt: Timestamp,
  closedAt: Timestamp.nullable(),
});

export const listContentReports = defineEndpoint({
  id: 'adminListContentReports',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/content-reports',
  auth: 'admin',
  summary: 'Phase 15B: reports on club posts and clubs, oldest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['open', 'actioned', 'dismissed']).default('open'),
  }),
  response: { status: 200, schema: page(ContentReport) },
});

export const actOnContentReport = defineEndpoint({
  id: 'adminActOnContentReport',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/content-reports/{id}/actions',
  auth: 'admin',
  summary: 'Phase 15B: restore, keep disabled, remove (admin) or dismiss a content report.',
  params: z.strictObject({ id: ReportId }),
  body: z.strictObject({
    action: z.enum(['dismiss', 'restore', 'hide', 'remove']),
    note: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: ContentReport },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

// --- Phase 15B: club access and clubs (ADR 0043) --------------------------------------------

const AdminClubRequest = z.strictObject({
  requestId: Uuidv7,
  userId: PublicUserId.describe('The requester (staff only).'),
  collegeName: z.string().max(200).nullable(),
  kind: z.enum(['new', 'renewal', 'claim']).describe('Phase 26: "claim" for an unclaimed page.'),
  club: z.strictObject({ clubId: Uuidv7, name: z.string().max(80) }).nullable(),
  proposed: z
    .strictObject({
      name: z.string().max(80),
      category: ClubCategory,
      about: z.string().max(1000),
      similarClubs: z.array(z.string().max(80)).max(5).describe('Existing names that look alike.'),
    })
    .nullable(),
  roleInClub: z.string().max(80),
  clubLink: ShownLink.describe(
    'Phase 26: a claim may have no link; it then shows `https://vouch.invalid/claim` (see `kind`).',
  ),
  note: z
    .string()
    .max(500)
    .nullable()
    .optional()
    .describe("Phase 26: the claimant's text proof (purged with the proof)."),
  hasProof: z.boolean(),
  hasCoordinator: z.boolean(),
  guidelinesVersion: z.string().max(40),
  status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']),
  decisionReason: z.string().max(500).nullable(),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const listClubRequests = defineEndpoint({
  id: 'adminListClubRequests',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/club-requests',
  auth: 'admin',
  summary: 'Phase 15B: club access requests, oldest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']).default('pending'),
  }),
  response: { status: 200, schema: page(AdminClubRequest) },
});

export const getClubRequestEvidence = defineEndpoint({
  id: 'adminGetClubRequestEvidence',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/club-requests/{id}/evidence',
  auth: 'admin',
  summary: 'Phase 15B: the faculty coordinator and proof of a request, decrypted. Logged.',
  description:
    'Each view writes `platform.pii_access_log` (purpose `club_review`) and the audit log. Both ' +
    'are deleted CLUB_PROOF_RETENTION_DAYS after the decision.',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      coordinator: z
        .strictObject({ name: z.string().max(100), email: z.string().max(254) })
        .nullable(),
      proof: z
        .strictObject({
          contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
          base64: z.string().max(16_000_000),
        })
        .nullable(),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const decideClubRequest = defineEndpoint({
  id: 'adminDecideClubRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/club-requests/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15B: approve or reject club access, with a reason shown to the requester.',
  description:
    'Approving a new club creates it. A grant lasts CLUB_GRANT_MONTHS; at most CLUB_MAX_POSTERS ' +
    'active posters per club.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: AdminClubRequest },
  errors: ['NOT_FOUND', 'CONFLICT', 'CLUB_POSTERS_FULL'],
});

const AdminClub = z.strictObject({
  clubId: Uuidv7,
  name: z.string().max(80),
  category: ClubCategory,
  collegeName: z.string().max(200).nullable(),
  about: z.string().max(1000),
  instagram: ShownLink.nullable(),
  website: ShownLink.nullable(),
  status: z
    .enum(['unclaimed', 'active', 'suspended', 'hidden'])
    .describe('Phase 26: "hidden" (Phase 15B) while clubs.v1 is off; then suspended or unclaimed.'),
  hiddenReason: z.string().max(500).nullable(),
  disabled: z.boolean().describe('Disabled by a report (disable first).'),
  official: z.boolean(),
  activePosters: z.int().min(0),
  createdAt: Timestamp,
  campusName: z
    .string()
    .max(200)
    .nullable()
    .optional()
    .describe('Phase 26: null for a club with no campus (college-wide).'),
  slug: z.string().max(60).optional(),
  logo: PhotoUrls.nullable()
    .optional()
    .describe('Phase 26 follow-up: null shows the generated placeholder (staff never upload one).'),
  faculty: z
    .strictObject({
      name: z.string().max(80),
      department: z.string().max(80).nullable(),
      verified: z.boolean(),
    })
    .nullable()
    .optional()
    .describe('Phase 26: the faculty coordinator (a name only).'),
});

export const listAdminClubs = defineEndpoint({
  id: 'adminListClubs',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/clubs',
  auth: 'admin',
  summary: 'Phase 15B: clubs, by name.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['unclaimed', 'active', 'suspended', 'hidden']).default('active'),
    q: z.string().trim().max(80).optional(),
    noCampus: z
      .stringbool()
      .optional()
      .describe('Phase 26: only clubs of a college that have no campus yet.'),
    collegeId: CollegeId.optional().describe('Phase 26: only clubs of this college.'),
  }),
  response: { status: 200, schema: page(AdminClub) },
});

export const updateAdminClub = defineEndpoint({
  id: 'adminUpdateClub',
  module: 'admin',
  method: 'PATCH',
  path: '/v1/admin/clubs/{id}',
  auth: 'admin',
  summary: 'Phase 15B: edit a club (admin).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    category: ClubCategory.optional(),
    about: z.string().trim().max(1000).optional(),
    instagramUrl: ShownLink.shape.url.nullable().optional(),
    websiteUrl: ShownLink.shape.url.nullable().optional(),
    note: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: AdminClub },
  errors: ['NOT_FOUND', 'CONFLICT', 'LINK_NOT_ALLOWED'],
});

export const hideAdminClub = defineEndpoint({
  id: 'adminHideClub',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/clubs/{id}/visibility',
  auth: 'admin',
  summary: 'Phase 15B: hide a club (and all its posts) or show it again (admin).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ hidden: z.boolean(), note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminClub },
  errors: ['NOT_FOUND'],
});

export const createAdminClub = defineEndpoint({
  id: 'adminCreateClub',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/clubs',
  auth: 'admin',
  summary: 'Phase 26: create an unclaimed club page (admin); students can then claim it.',
  description:
    'Give a campus (its college follows) or a college (a college-wide club). The id is the ' +
    'idempotency key. The logo is added by its club admin later.',
  idempotency: 'body',
  idempotencyField: 'clubId',
  body: z
    .strictObject({
      clubId: Uuidv7,
      name: z.string().trim().min(2).max(80),
      category: ClubCategory,
      about: z.string().trim().max(1000).default(''),
      campusId: CampusId.optional(),
      collegeId: CollegeId.optional(),
    })
    .refine((b) => b.campusId !== undefined || b.collegeId !== undefined, {
      message: 'give a campus or a college',
    }),
  response: { status: 200, schema: AdminClub },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const assignAdminClubCampus = defineEndpoint({
  id: 'adminAssignClubCampus',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/clubs/{id}/campus',
  auth: 'admin',
  summary: "Phase 26: set a club's campus (a campus of the club's college).",
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ campusId: CampusId, note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminClub },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const verifyAdminClubFaculty = defineEndpoint({
  id: 'adminVerifyClubFaculty',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/clubs/{id}/faculty',
  auth: 'admin',
  summary: "Phase 26: mark a club's faculty coordinator as checked by staff (or undo it).",
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ verified: z.boolean(), note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminClub },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const listAdminClubCampuses = defineEndpoint({
  id: 'adminListClubCampuses',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/club-campuses',
  auth: 'admin',
  summary: 'Phase 26: campuses as "College · Campus", for the club forms.',
  response: {
    status: 200,
    schema: z.strictObject({
      items: z.array(z.strictObject({ id: CampusId, name: z.string().min(1).max(400) })).max(2000),
    }),
  },
});

const AdminClubHandover = z.strictObject({
  handoverId: Uuidv7,
  club: z.strictObject({ clubId: Uuidv7, name: z.string().max(80) }),
  fromUserId: PublicUserId.describe('The nominating admin (staff only).'),
  toUserId: PublicUserId.describe('The nominated editor (staff only).'),
  outgoing: z.enum(['editor', 'leave']),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  decisionReason: z.string().max(500).nullable(),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const listAdminClubHandovers = defineEndpoint({
  id: 'adminListClubHandovers',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/club-handovers',
  auth: 'admin',
  summary: 'Phase 26: club handovers, oldest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).default('pending'),
  }),
  response: { status: 200, schema: page(AdminClubHandover) },
});

export const decideAdminClubHandover = defineEndpoint({
  id: 'adminDecideClubHandover',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/club-handovers/{id}/decision',
  auth: 'admin',
  summary: 'Phase 26: approve or reject a handover; both admins are told.',
  description:
    'On approval the successor becomes an admin and the nominating admin an editor, or leaves. ' +
    'CONFLICT when either is no longer a member, or the successor is no longer eligible.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: AdminClubHandover },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

const ClubPoster = z.strictObject({
  grantId: Uuidv7,
  clubId: Uuidv7,
  clubName: z.string().max(80),
  userId: PublicUserId,
  startsAt: Timestamp,
  expiresAt: Timestamp,
});

export const listClubPosters = defineEndpoint({
  id: 'adminListClubPosters',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/club-posters',
  auth: 'admin',
  summary: 'Phase 15B: who can post for which club (admin only).',
  query: z.strictObject({ ...PageQuery.shape, clubId: Uuidv7.optional() }),
  response: { status: 200, schema: page(ClubPoster) },
});

export const revokeClubGrant = defineEndpoint({
  id: 'adminRevokeClubGrant',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/club-posters/{id}/revoke',
  auth: 'admin',
  summary: "Phase 15B: end a poster's club access now (admin).",
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: z.strictObject({ revoked: z.literal(true) }) },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

// --- Phase 15B, Stage 2: club posts (ADR 0044) ----------------------------------------------

/** A post as staff see it: its state and checks; who wrote it is only in its history (admin). */
const AdminPost = z.strictObject({
  ...ClubPost.shape,
  status: z.enum(['processing', 'in_review', 'published', 'held', 'rejected']),
  reviewReasons: z
    .array(z.string().max(80))
    .max(20)
    .describe('Why the checks sent it to review (rule ids, "first_posts", "image").'),
  reviewReason: z.string().max(500).nullable(),
  official: z.boolean().describe('Posted by staff as the club or as Vouch.'),
  pinned: z
    .enum(['all', 'college'])
    .nullable()
    .describe("Pinned for everyone, or for the club's college (admins)."),
  disabled: z.boolean().describe('Disabled by a report (disable first).'),
  hidden: z.boolean(),
  hiddenReason: z.string().max(500).nullable(),
  deleted: z.boolean(),
  imagesPending: z.int().min(0).max(6),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});

const PostStatus = z.enum(['processing', 'in_review', 'published', 'held', 'rejected']);

export const listPostReviews = defineEndpoint({
  id: 'adminListPostReviews',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/post-reviews',
  auth: 'admin',
  summary: 'Phase 15B: club posts waiting for review, oldest first.',
  query: PageQuery,
  response: { status: 200, schema: page(AdminPost) },
});

export const decidePost = defineEndpoint({
  id: 'adminDecidePost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15B: approve, hold or reject a club post, with a reason the poster sees.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['approve', 'hold', 'reject']),
    reason: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: AdminPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const listAdminPosts = defineEndpoint({
  id: 'adminListPosts',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/posts',
  auth: 'admin',
  summary: 'Phase 15B: club posts, newest first, by club and status.',
  query: z.strictObject({
    ...PageQuery.shape,
    clubId: Uuidv7.optional(),
    status: PostStatus.optional(),
    deleted: z.stringbool().default(false),
  }),
  response: { status: 200, schema: page(AdminPost) },
});

export const hideAdminPost = defineEndpoint({
  id: 'adminHidePost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts/{id}/visibility',
  auth: 'admin',
  summary: 'Phase 15B: hide a post from the feed or show it again (moderators).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ hidden: z.boolean(), note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const removeAdminPost = defineEndpoint({
  id: 'adminRemovePost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts/{id}/removal',
  auth: 'admin',
  summary: 'Phase 15B: remove a post (admin), with a reason the poster sees.',
  description: 'The post is kept hidden for LEGAL_RETENTION_DAYS (longer under a legal hold).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ reason: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: AdminPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const pinAdminPost = defineEndpoint({
  id: 'adminPinPost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts/{id}/pin',
  auth: 'admin',
  summary: "Phase 15B: pin a published post for everyone or for its club's college (admin).",
  description: 'At most FEED_MAX_PINS per scope (everyone, and each college).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ scope: z.enum(['all', 'college']) }),
  response: { status: 200, schema: AdminPost },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const unpinAdminPost = defineEndpoint({
  id: 'adminUnpinPost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts/{id}/unpin',
  auth: 'admin',
  summary: 'Phase 15B: unpin a post (admin).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({}),
  response: { status: 200, schema: AdminPost },
  errors: ['NOT_FOUND'],
});

export const createAdminPost = defineEndpoint({
  id: 'adminCreatePost',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/posts',
  auth: 'admin',
  summary: 'Phase 15B: Post as Vouch, or as any club (admin). Published at once; audited.',
  description:
    'The link rules of the feed apply. Staff posts have no poster: the history names the staff ' +
    'member. Text and event details only (no images in this phase).',
  body: z
    .strictObject({
      clubId: Uuidv7.optional().describe('Defaults to the official Vouch club.'),
      kind: z.enum(['event', 'update']),
      body: z.string().trim().min(1).max(2000),
      event: z
        .strictObject({
          title: z.string().trim().min(2).max(120),
          startsAt: Timestamp,
          endsAt: Timestamp.optional(),
          venue: z.string().trim().max(160).optional(),
          city: z.string().trim().max(80).optional(),
          registrationUrl: z
            .string()
            .trim()
            .max(300)
            .regex(/^https:\/\/[^\s]+$/)
            .optional(),
        })
        .optional(),
      audience: z.enum(['all', 'college']).default('all'),
    })
    .refine((b) => (b.kind === 'event') === (b.event !== undefined), {
      message: 'an event needs event details, and an update has none',
    }),
  response: { status: 201, schema: AdminPost },
  errors: ['NOT_FOUND', 'LINK_NOT_ALLOWED'],
});

export const getPostHistory = defineEndpoint({
  id: 'adminGetPostHistory',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/posts/{id}/history',
  auth: 'admin',
  summary: 'Phase 15B: who wrote a post and every version of it (admin only; audited).',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      author: z.discriminatedUnion('type', [
        z.strictObject({
          type: z.literal('user'),
          userId: PublicUserId.nullable().describe('Null once the account is deleted.'),
        }),
        z.strictObject({ type: z.literal('staff'), staffId: Uuidv7 }),
      ]),
      versions: z
        .array(
          z.strictObject({
            at: Timestamp,
            editor: z.discriminatedUnion('type', [
              z.strictObject({
                type: z.literal('user'),
                userId: PublicUserId.nullable().describe('Null once the account is deleted.'),
              }),
              z.strictObject({ type: z.literal('staff'), staffId: Uuidv7 }),
            ]),
            snapshot: z.record(z.string(), z.unknown()),
          }),
        )
        .max(200),
    }),
  },
  errors: ['NOT_FOUND'],
});

// --- Phase 15A, Stage 5: grievances (ADR 0037) ----------------------------------------------

const Grievance = z.strictObject({
  grievanceId: Uuidv7,
  reference: z.string().max(20),
  kind: z.enum([
    'intimate_image',
    'impersonation',
    'takedown_order',
    'urgent',
    'privacy',
    'account',
    'other',
  ]),
  targetUserId: PublicUserId.nullable(),
  targetText: z.string().max(300).nullable(),
  description: z.string().max(4000),
  orderReference: z.string().max(200).nullable(),
  status: z.enum(['open', 'resolved', 'rejected']),
  ackDueAt: Timestamp,
  resolveDueAt: Timestamp,
  acknowledgedAt: Timestamp.nullable(),
  resolvedAt: Timestamp.nullable(),
  reportId: ReportId.nullable(),
  createdAt: Timestamp,
});

export const listGrievances = defineEndpoint({
  id: 'adminListGrievances',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/grievances',
  auth: 'admin',
  summary: 'Phase 15A: grievances and takedown requests, earliest deadline first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['open', 'resolved', 'rejected']).default('open'),
  }),
  response: { status: 200, schema: page(Grievance) },
});

export const resolveGrievance = defineEndpoint({
  id: 'adminResolveGrievance',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/grievances/{id}/resolution',
  auth: 'admin',
  summary: 'Phase 15A: resolve or reject a grievance; the complainant is emailed the outcome.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    outcome: z.enum(['resolved', 'rejected']),
    note: z.string().trim().min(1).max(1000).describe('Sent to the complainant.'),
  }),
  response: { status: 200, schema: Grievance },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

// --- Phase 15A, Stage 5: lawful requests (ADR 0036) -----------------------------------------

const LawfulScope = z.enum([
  'account',
  'contact',
  'profile',
  'activity',
  'moderation',
  'clubs',
  'gossip',
]);
const LawfulStatus = z.enum(['pending', 'approved', 'rejected', 'closed']);

const LawfulRequest = z.strictObject({
  requestId: Uuidv7,
  userId: PublicUserId.nullable().describe('Null when the account is gone.'),
  authority: z.string().max(200),
  reference: z.string().max(100),
  legalBasis: z.string().max(500),
  scope: z.array(LawfulScope).min(1),
  status: LawfulStatus,
  requestedBy: z.string().max(100),
  decisions: z
    .array(
      z.strictObject({
        by: z.string().max(100),
        decision: z.enum(['approve', 'reject']),
        at: Timestamp,
      }),
    )
    .max(10),
  approvalsNeeded: z.int().min(0).max(10),
  holdActive: z.boolean(),
  disclosure: z.strictObject({ watermark: z.string().max(500), expiresAt: Timestamp }).nullable(),
  createdAt: Timestamp,
});

export const createLawfulRequest = defineEndpoint({
  id: 'adminCreateLawfulRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/lawful-requests',
  auth: 'admin',
  summary: 'Phase 15A: record a lawful request about one account (admin only).',
  description:
    'Places a legal hold at once (the data is preserved, also if the account is deleted). ' +
    'Needs `LAWFUL_EXPORT_APPROVERS` active admins (the requester and at least one other); ' +
    'with fewer it is refused (LAWFUL_APPROVERS_UNAVAILABLE): follow the manual runbook.',
  body: z.strictObject({
    userId: PublicUserId,
    authority: z.string().trim().min(1).max(200),
    reference: z.string().trim().min(1).max(100),
    legalBasis: z.string().trim().min(1).max(500),
    scope: z.array(LawfulScope).min(1).max(7),
  }),
  response: { status: 201, schema: LawfulRequest },
  errors: ['NOT_FOUND', 'LAWFUL_APPROVERS_UNAVAILABLE'],
});

export const listLawfulRequests = defineEndpoint({
  id: 'adminListLawfulRequests',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/lawful-requests',
  auth: 'admin',
  summary: 'Phase 15A: lawful requests, newest first (admin only).',
  query: z.strictObject({ ...PageQuery.shape, status: LawfulStatus.default('pending') }),
  response: { status: 200, schema: page(LawfulRequest) },
});

export const decideLawfulRequest = defineEndpoint({
  id: 'adminDecideLawfulRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/lawful-requests/{id}/decision',
  auth: 'admin',
  summary: 'Phase 15A: approve or reject a lawful request (not its requester).',
  description:
    'The requester cannot decide (FORBIDDEN); each admin decides once (CONFLICT). One ' +
    'rejection rejects it and releases the hold. With enough approvals the package is built, ' +
    'watermarked and kept for `LAWFUL_EXPORT_TTL_HOURS` (24 h).',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().min(1).max(500),
  }),
  response: { status: 200, schema: LawfulRequest },
  errors: ['NOT_FOUND', 'CONFLICT', 'FORBIDDEN'],
});

export const getLawfulPackage = defineEndpoint({
  id: 'adminGetLawfulPackage',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/lawful-requests/{id}/package',
  auth: 'admin',
  summary: 'Phase 15A: the approved, watermarked package (until it expires). Audited.',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      watermark: z.string().max(500),
      expiresAt: Timestamp,
      package: z.record(z.string(), z.unknown()),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const closeLawfulRequest = defineEndpoint({
  id: 'adminCloseLawfulRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/lawful-requests/{id}/close',
  auth: 'admin',
  summary: 'Phase 15A: close a request and release its legal hold.',
  description:
    'Erasure that waited for the hold (a deleted account) starts now. The disclosure record ' +
    'stays.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ note: z.string().trim().min(1).max(500) }),
  response: { status: 200, schema: LawfulRequest },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

// --- Phase 17, Stage 4 (ADR 0062): ranking experiments, recommendation metrics, fairness -------

const VariantConfig = z
  .strictObject({
    weightRecency: z.number().min(0).max(2).optional(),
    weightCompleteness: z.number().min(0).max(2).optional(),
    weightNewUser: z.number().min(0).max(2).optional(),
    weightIntent: z.number().min(0).max(2).optional(),
    weightInterests: z.number().min(0).max(2).optional(),
    weightLifestyle: z.number().min(0).max(2).optional(),
    weightLanguage: z.number().min(0).max(2).optional(),
    weightStyle: z.number().min(0).max(2).optional(),
    weightRelevance: z.number().min(0).max(2).optional(),
    weightCf: z.number().min(0).max(2).optional(),
    explorationRate: z.number().min(0).max(0.3).optional(),
    learning: z.literal(false).optional(),
    cf: z.literal(false).optional(),
  })
  .describe(
    'Ranker settings only: weights, exploration, and turning learning or collaborative ' +
      'filtering off. Filters, safety and dealbreakers cannot be changed.',
  );

const ExperimentVariant = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,23}$/),
  weight: z.int().min(1).max(99).describe('Percent of students; all variants add up to 100.'),
  config: VariantConfig,
});

const Experiment = z.strictObject({
  id: Uuidv7,
  name: z.string(),
  hypothesis: z.string(),
  status: z.enum(['running', 'stopped']),
  variants: z.array(ExperimentVariant),
  assigned: z.int().describe('Students recorded in a variant so far.'),
  startedAt: Timestamp,
  stoppedAt: Timestamp.nullable(),
  stopNote: z.string().nullable(),
});

export const listExperiments = defineEndpoint({
  id: 'adminListExperiments',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/experiments',
  auth: 'admin',
  summary: 'Phase 17: the 20 most recent ranking experiments.',
  response: { status: 200, schema: z.strictObject({ items: z.array(Experiment) }) },
});

export const startExperiment = defineEndpoint({
  id: 'adminStartExperiment',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/experiments',
  auth: 'admin',
  summary:
    'Phase 17: start a ranking experiment (admin). Only one runs at a time; the first variant ' +
    'is `control` with no changes; weights add up to 100. Audited.',
  body: z.strictObject({
    name: z.string().trim().min(3).max(80),
    hypothesis: z.string().trim().max(500).default(''),
    variants: z.array(ExperimentVariant).min(2).max(4),
  }),
  response: { status: 201, schema: Experiment },
  errors: ['VALIDATION_FAILED', 'CONFLICT'],
});

export const stopExperiment = defineEndpoint({
  id: 'adminStopExperiment',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/experiments/{id}/stop',
  auth: 'admin',
  summary:
    'Phase 17: stop the running experiment; everyone returns to the current settings. Audited.',
  params: z.strictObject({ id: Uuidv7 }),
  body: z.strictObject({ note: z.string().trim().min(1).max(500) }),
  idempotency: 'path',
  idempotencyField: 'id',
  response: { status: 200, schema: Experiment },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

const Ratio = z.number().nullable();
const MetricsRow = z.strictObject({
  day: z.string(),
  variant: z.string().describe("'all' is everyone; 'unassigned' is outside the experiment."),
  activeStudents: z.int(),
  impressions: z.int(),
  likes: z.int(),
  matches: z.int(),
  goodConversations: z.int(),
  topDecileLikeShare: Ratio,
  returnD7: Ratio,
  returnD30: Ratio,
  goodConversationsPerActiveStudent: Ratio,
  matchesPer100Likes: Ratio,
  shareWithMatch: Ratio,
  reportsAndBlocksPer1000Impressions: Ratio,
});

export const getRecsMetrics = defineEndpoint({
  id: 'adminGetRecsMetrics',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/recommendations/metrics',
  auth: 'admin',
  summary: 'Phase 17: the daily recommendation metrics per variant (aggregates only).',
  query: z.strictObject({ days: z.coerce.number().int().min(1).max(90).default(14) }),
  response: { status: 200, schema: z.strictObject({ items: z.array(MetricsRow) }) },
});

export const getFairnessReports = defineEndpoint({
  id: 'adminGetFairnessReports',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/recommendations/fairness',
  auth: 'admin',
  summary:
    'Phase 17: monthly fairness reports (exposure and like distribution, new profiles, gender in ' +
    'aggregate). Never religion, caste, language, home state or diet.',
  response: {
    status: 200,
    schema: z.strictObject({
      items: z.array(
        z.strictObject({ month: z.string(), report: z.record(z.string(), z.unknown()) }),
      ),
    }),
  },
});

// --- Phase 29 (ADR 0135): Radar campus areas, named by staff --------------------------------

export const listRadarAreas = defineEndpoint({
  id: 'adminListRadarAreas',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/radar/areas',
  auth: 'admin',
  summary: 'Phase 29: the named campus areas of the Radar map, by campus cluster.',
  query: z.strictObject({ clusterId: z.uuid().optional() }),
  response: { status: 200, schema: z.strictObject({ items: z.array(RadarArea).max(1000) }) },
});

export const putRadarArea = defineEndpoint({
  id: 'adminPutRadarArea',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/radar/areas/{id}',
  auth: 'admin',
  summary: 'Phase 29: create or change a named campus area (public places only). Audited.',
  params: z.strictObject({ id: RadarAreaId }),
  body: z.strictObject({
    clusterId: z.uuid(),
    name: z.string().trim().min(1).max(80),
    cells: z.array(RadarAreaCell).min(1).max(200),
  }),
  response: { status: 200, schema: RadarArea },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const deleteRadarArea = defineEndpoint({
  id: 'adminDeleteRadarArea',
  module: 'admin',
  method: 'DELETE',
  path: '/v1/admin/radar/areas/{id}',
  auth: 'admin',
  summary: 'Phase 29: remove a named campus area. Idempotent. Audited.',
  params: z.strictObject({ id: RadarAreaId }),
  response: { status: 200, schema: z.strictObject({ removed: z.boolean() }) },
});

export const adminEndpoints = [
  listRadarAreas,
  putRadarArea,
  deleteRadarArea,
  listGrievances,
  resolveGrievance,
  createLawfulRequest,
  listLawfulRequests,
  decideLawfulRequest,
  getLawfulPackage,
  closeLawfulRequest,
  listAppeals,
  decideAppeal,
  listChatFlags,
  decideChatFlag,
  chatRulePrecision,
  listVerificationRequests,
  getVerificationRequestImage,
  decideVerificationRequest,
  listContentReports,
  actOnContentReport,
  listClubRequests,
  getClubRequestEvidence,
  decideClubRequest,
  listAdminClubs,
  updateAdminClub,
  hideAdminClub,
  listClubPosters,
  revokeClubGrant,
  createAdminClub,
  assignAdminClubCampus,
  verifyAdminClubFaculty,
  listAdminClubCampuses,
  listAdminClubHandovers,
  decideAdminClubHandover,
  listPostReviews,
  decidePost,
  listAdminPosts,
  hideAdminPost,
  removeAdminPost,
  getPostHistory,
  pinAdminPost,
  unpinAdminPost,
  createAdminPost,
  getVerificationImage,
  adminLogin,
  adminLogout,
  listPanels,
  listOverdueDeletions,
  unblockUsers,
  listReports,
  getReport,
  actOnReport,
  listPhotoReviews,
  decidePhoto,
  listVerificationReviews,
  decideVerification,
  getUser,
  listBans,
  createBan,
  liftBan,
  listRestrictions,
  getRestriction,
  createRestriction,
  liftRestriction,
  reviewRestriction,
  listAuditLog,
  listFlags,
  putFlag,
  listCollegeOpenings,
  putCollegeOpening,
  getFaceSignupStatus,
  listVerificationColleges,
  listFaceTemplateFailures,
  retryFaceTemplate,
  listExperiments,
  startExperiment,
  stopExperiment,
  getRecsMetrics,
  getFairnessReports,
];
