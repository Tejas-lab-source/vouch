// @ts-check
import { z } from 'zod';
import {
  ContentReportCategory,
  ContentTargetType,
  ReportCategory,
  ReportContext,
} from '../common/codes.js';
import { ImageContentType, MAX_UPLOAD_BYTES } from '../common/codes.js';
import { ConversationId, PublicUserId, ReportId, Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEndpoint, EmptyBody } from './endpoint.js';

export const blockUser = defineEndpoint({
  id: 'blockUser',
  module: 'safety',
  method: 'POST',
  path: '/v1/blocks',
  auth: 'user',
  summary: 'Block a user. Both users disappear from each other’s decks, matches and chats.',
  description: 'Idempotent on the target: blocking twice is a no-op with the same result.',
  idempotency: 'body',
  idempotencyField: 'targetId',
  body: z.strictObject({ targetId: PublicUserId }),
  response: { status: 200, schema: z.strictObject({ blocked: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const reportUser = defineEndpoint({
  id: 'reportUser',
  module: 'safety',
  method: 'POST',
  path: '/v1/reports',
  auth: 'user',
  summary: 'Report a user. An evidence snapshot is taken at report time.',
  description:
    'For `chat` reports, `conversationId` is required and the last 20 messages are kept as ' +
    'evidence. Reporting does not block; clients usually offer both.',
  body: z
    .strictObject({
      targetId: PublicUserId,
      context: ReportContext,
      reason: ReportCategory,
      conversationId: ConversationId.optional(),
      note: z.string().max(500).optional(),
      // Phase 15A (ADR 0033): what exactly is reported, so it can be disabled at once.
      photoIndexes: z
        .array(z.int().min(0).max(5))
        .max(6)
        .optional()
        .describe('The photos reported, by their position on the card (0 is the first).'),
      messageSeqs: z
        .array(z.int().min(1))
        .max(20)
        .optional()
        .describe('The chat messages reported (seq numbers in `conversationId`).'),
      photosAreMine: z
        .boolean()
        .optional()
        .describe('With `fake_profile`: "they are using my photos" — handled as impersonation.'),
    })
    .refine(
      (body) => body.context !== 'chat' || body.conversationId !== undefined,
      'conversationId is required for chat reports',
    ),
  response: {
    status: 201,
    schema: z.strictObject({ reportId: ReportId, status: z.literal('open') }),
  },
  errors: ['NOT_FOUND', 'NOT_A_MEMBER'],
});

export const reportContent = defineEndpoint({
  id: 'reportContent',
  module: 'safety',
  method: 'POST',
  path: '/v1/reports/content',
  auth: 'user',
  summary: 'Phase 15B: report a club post or a club. A snapshot is kept as evidence.',
  description:
    'The same categories, deadlines and "disable first" rules as user reports (ADR 0041). The ' +
    'report names no person: posters are anonymous. `photoIndexes` names the post images by ' +
    'position. With `fake_profile`, `photosAreMine` means "these are my photos" (impersonation).',
  body: z.strictObject({
    targetType: ContentTargetType,
    targetId: Uuidv7.describe('The post id or club id.'),
    category: ContentReportCategory,
    note: z.string().max(500).optional(),
    photoIndexes: z.array(z.int().min(0).max(5)).max(6).optional(),
    photosAreMine: z.boolean().optional(),
  }),
  response: {
    status: 201,
    schema: z.strictObject({ reportId: ReportId, status: z.literal('open') }),
  },
  errors: ['NOT_FOUND', 'RATE_LIMITED', 'TEMPORARILY_UNAVAILABLE'],
});

const ImageFile = z.strictObject({
  contentType: ImageContentType,
  sizeBytes: z.int().min(1).max(MAX_UPLOAD_BYTES),
});
const UploadTarget = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()).describe('Headers the upload request must send.'),
  uploadId: Uuidv7.optional().describe(
    'Upload fix (ADR 0146): send the image to `uploadVerificationImage` with this id, over the ' +
      'signed-in session. `url` is that API route; verification images never go to storage ' +
      'from the device.',
  ),
});

export const createIdCardUploads = defineEndpoint({
  id: 'createIdCardUploads',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/id-card/uploads',
  auth: 'user',
  summary: 'Presigned URLs for a student ID photo and a selfie (ID-card sign-up only).',
  description:
    'Only for accounts in `pending_review` without a submitted review. The images are private: ' +
    'they are never served by the CDN and are deleted 30 days after the decision.',
  body: z.strictObject({ idCard: ImageFile, selfie: ImageFile }),
  response: {
    status: 201,
    schema: z.strictObject({
      submissionId: Uuidv7,
      idCard: UploadTarget,
      selfie: UploadTarget,
      expiresAt: Timestamp,
    }),
  },
  errors: ['FORBIDDEN', 'CONFLICT', 'UNSUPPORTED_MEDIA_TYPE', 'FILE_TOO_LARGE'],
});

export const submitIdCard = defineEndpoint({
  id: 'submitIdCard',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/id-card',
  auth: 'user',
  summary: 'Submit the uploaded ID and selfie for review.',
  description: 'Idempotent on the submission id. The account stays `pending_review` until decided.',
  idempotency: 'body',
  idempotencyField: 'submissionId',
  body: z.strictObject({ submissionId: Uuidv7 }),
  response: { status: 201, schema: z.strictObject({ status: z.literal('pending') }) },
  errors: ['FORBIDDEN', 'CONFLICT', 'NOT_FOUND', 'UPLOAD_NOT_UPLOADED'],
});

// --- Phase 15A, Path 2 (ADR 0032) ------------------------------------------------------

const FaceCheckId = Uuidv7;
const LivenessCredentials = z.strictObject({
  region: z.string().min(1).max(30),
  accessKeyId: z.string().min(1).max(200),
  secretAccessKey: z.string().min(1).max(200),
  sessionToken: z.string().min(1).max(4000),
  expiration: Timestamp,
});
const FaceCheckStart = z.strictObject({
  faceCheckId: FaceCheckId,
  sessionId: z.string().min(1).max(200).describe('The liveness session, for the SDK.'),
  provider: z.enum(['dev', 'rekognition']),
  credentials: LivenessCredentials.describe(
    'Short-lived (15 minutes), allowed only to stream this liveness check.',
  ),
});
const FaceCheckResult = z.strictObject({
  status: z.enum(['passed', 'failed']),
  attemptsLeftToday: z.int().min(0),
});
const DevSimulation = z
  .enum(['pass', 'spoof', 'other_face', 'minor', 'no_age'])
  .optional()
  .describe(
    'Development provider only (ignored otherwise): what the simulated check shows. Phase 30: ' +
      '`minor` (an under-18 age estimate) and `no_age` (no estimate) for face sign-ups.',
  );

export const createIdDocumentUploads = defineEndpoint({
  id: 'createIdDocumentUploads',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/id-documents/uploads',
  auth: 'user',
  summary: 'Phase 15A (Path 2): upload targets for the front and back of the student ID.',
  description:
    'After a passed face check (VERIFICATION_STEP_MISSING). Send each image to its target with ' +
    '`uploadVerificationImage` (ADR 0146: through the API, which encrypts it; no plain copy is ' +
    'stored), then submit with `submitIdCard`. The images go 30 days after the decision.',
  body: z.strictObject({ front: ImageFile, back: ImageFile }),
  response: {
    status: 201,
    schema: z.strictObject({
      submissionId: Uuidv7,
      front: UploadTarget,
      back: UploadTarget,
      expiresAt: Timestamp,
    }),
  },
  errors: [
    'FORBIDDEN',
    'CONFLICT',
    'UNSUPPORTED_MEDIA_TYPE',
    'FILE_TOO_LARGE',
    'VERIFICATION_STEP_MISSING',
  ],
});

export const getVerificationStatus = defineEndpoint({
  id: 'getVerificationStatus',
  module: 'safety',
  method: 'GET',
  path: '/v1/verification/status',
  auth: 'user',
  summary: 'Phase 15A: where a Path 2 sign-up stands, step by step.',
  response: {
    status: 200,
    schema: z.strictObject({
      phoneVerified: z.boolean(),
      referencePhoto: z.boolean(),
      faceCheck: z.enum(['none', 'passed', 'failed']),
      faceChecksLeftToday: z.int().min(0),
      idCard: z.enum(['none', 'pending', 'approved', 'rejected']),
      provider: z.enum(['dev', 'rekognition']),
      accountCheck: z
        .enum(['none', 'checking', 'passed'])
        .optional()
        .describe(
          'Phase 30 (ADR 0140): face sign-ups only. `checking`: held for a person to check ' +
            '("We\'re checking your account"; the reason is never shown); `passed`: active.',
        ),
    }),
  },
});

export const createReferencePhotoUpload = defineEndpoint({
  id: 'createReferencePhotoUpload',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/reference-photo/uploads',
  auth: 'user',
  summary: 'Phase 15A: an upload target for the reference photo (a clear photo of your face).',
  description:
    'Private and never shown on the profile. Send it with `uploadVerificationImage` (ADR 0146: ' +
    'through the API, which encrypts it; no plain copy is stored), then `submitReferencePhoto`. ' +
    'The live face check is matched against it.',
  body: z.strictObject({ photo: ImageFile }),
  response: {
    status: 201,
    schema: z.strictObject({ uploadId: Uuidv7, photo: UploadTarget, expiresAt: Timestamp }),
  },
  errors: ['FORBIDDEN', 'UNSUPPORTED_MEDIA_TYPE', 'FILE_TOO_LARGE', 'VERIFICATION_STEP_MISSING'],
});

export const submitReferencePhoto = defineEndpoint({
  id: 'submitReferencePhoto',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/reference-photo',
  auth: 'user',
  summary: 'Phase 15A: store the uploaded reference photo (encrypted).',
  body: z.strictObject({ uploadId: Uuidv7 }),
  response: { status: 201, schema: z.strictObject({ stored: z.literal(true) }) },
  errors: ['FORBIDDEN', 'NOT_FOUND', 'UPLOAD_NOT_UPLOADED'],
});

export const uploadVerificationImage = defineEndpoint({
  id: 'uploadVerificationImage',
  module: 'safety',
  method: 'PUT',
  path: '/v1/verification/uploads/{uploadId}',
  auth: 'user',
  summary: 'Upload fix (ADR 0146): send one verification image (reference photo, ID side, selfie).',
  description:
    'The raw image bytes, with `content-type` set to the image type. The id comes from a ' +
    '`create…Uploads` call. The server checks the size and the real file type, re-encodes the ' +
    'image (which removes metadata and fixes rotation), encrypts it in memory and stores only ' +
    'the encrypted copy, in the private bucket. Then submit as before.',
  params: z.strictObject({ uploadId: Uuidv7 }),
  binaryBody: { contentTypes: [...ImageContentType.options], maxBytes: MAX_UPLOAD_BYTES },
  response: { status: 200, schema: z.strictObject({ stored: z.literal(true) }) },
  errors: ['NOT_FOUND', 'UNSUPPORTED_MEDIA_TYPE', 'FILE_TOO_LARGE', 'STORAGE_UNAVAILABLE'],
});

export const startFaceCheck = defineEndpoint({
  id: 'startFaceCheck',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/face-check',
  auth: 'user',
  summary: 'Phase 15A: start a short live face check.',
  description:
    'Needs a verified phone, biometric consent and a reference photo (VERIFICATION_STEP_MISSING). ' +
    '`FACE_CHECK_ATTEMPTS_PER_DAY` attempts a day (FACE_CHECK_LIMIT). Phase 32: at the service-wide ' +
    '`FACE_DAILY_CAP` no session starts until the next day (FACE_CHECKS_PAUSED).',
  body: EmptyBody,
  response: { status: 201, schema: FaceCheckStart },
  errors: [
    'FORBIDDEN',
    'VERIFICATION_STEP_MISSING',
    'FACE_CHECK_LIMIT',
    'FACE_CHECKS_PAUSED',
    'FEATURE_DISABLED',
  ],
});

export const completeFaceCheck = defineEndpoint({
  id: 'completeFaceCheck',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/face-check/{id}/result',
  auth: 'user',
  summary: 'Phase 15A: read the face check result on the server (never trusted from the client).',
  description:
    'Passes when liveness and the 1:1 match with the reference photo both pass. A possible ' +
    'duplicate account is not refused here: it goes to the moderator with the review. A result ' +
    'is read once; a replay answers the stored outcome.',
  params: z.strictObject({ id: FaceCheckId }),
  body: z.strictObject({ simulate: DevSimulation }),
  response: { status: 200, schema: FaceCheckResult },
  errors: ['NOT_FOUND', 'FACE_CHECK_FAILED'],
});

export const createFaceCheckWebLink = defineEndpoint({
  id: 'createFaceCheckWebLink',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/face-check/web-link',
  auth: 'user',
  summary: 'Phase 15A: "Finish your face check on the web" when the app cannot run it.',
  description:
    'A single-use link valid `FACE_WEB_FALLBACK_TTL_MINUTES` (15), bound to this account and one ' +
    'attempt. The token is in the URL fragment.',
  body: EmptyBody,
  response: { status: 201, schema: z.strictObject({ url: z.url(), expiresAt: Timestamp }) },
  errors: ['VERIFICATION_STEP_MISSING', 'FACE_CHECK_LIMIT', 'FEATURE_DISABLED'],
});

const LinkToken = z.string().min(20).max(100);

export const startFaceCheckFromLink = defineEndpoint({
  id: 'startFaceCheckFromLink',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/face-check/link/start',
  auth: 'public',
  summary: 'Phase 15A: start the face check from a web-fallback link (no sign-in on that browser).',
  body: z.strictObject({ token: LinkToken }),
  response: { status: 201, schema: FaceCheckStart },
  errors: [
    'SECURITY_LINK_INVALID',
    'FACE_CHECK_LIMIT',
    'FACE_CHECKS_PAUSED',
    'RATE_LIMITED',
    'FEATURE_DISABLED',
  ],
});

export const completeFaceCheckFromLink = defineEndpoint({
  id: 'completeFaceCheckFromLink',
  module: 'safety',
  method: 'POST',
  path: '/v1/verification/face-check/link/result',
  auth: 'public',
  summary: 'Phase 15A: the result of a face check started from a web-fallback link.',
  body: z.strictObject({ token: LinkToken, faceCheckId: FaceCheckId, simulate: DevSimulation }),
  response: { status: 200, schema: FaceCheckResult },
  errors: ['SECURITY_LINK_INVALID', 'NOT_FOUND', 'FACE_CHECK_FAILED', 'RATE_LIMITED'],
});

/** Someone the caller blocked (Phase 13 settings). */
export const BlockedUser = z.strictObject({
  userId: PublicUserId,
  name: z.string().min(1).max(50).nullable().describe('Null when their profile is gone.'),
  blockedAt: Timestamp,
});

export const listMyBlocks = defineEndpoint({
  id: 'listMyBlocks',
  module: 'safety',
  method: 'GET',
  path: '/v1/me/blocks',
  auth: 'user',
  summary: 'The people you blocked, newest first.',
  description: 'Only your own blocks: who blocked you is never revealed.',
  response: { status: 200, schema: z.strictObject({ items: z.array(BlockedUser).max(1000) }) },
});

export const unblockUser = defineEndpoint({
  id: 'unblockUser',
  module: 'safety',
  method: 'DELETE',
  path: '/v1/blocks/{userId}',
  auth: 'user',
  summary: 'Remove your block on a user.',
  description:
    'Idempotent: unblocking someone not blocked returns `unblocked: false`. An ended match or ' +
    'closed conversation is not restored; you may see each other in decks again.',
  params: z.strictObject({ userId: PublicUserId }),
  response: { status: 200, schema: z.strictObject({ unblocked: z.boolean() }) },
});

// --- Phase 15A, Stage 4: warnings, appeals, verification requests (ADR 0035) ------------

const Warning = z.strictObject({
  warningId: Uuidv7,
  reason: z.string().min(1).max(500),
  createdAt: Timestamp,
  acknowledgedAt: Timestamp.nullable(),
});

export const listMyWarnings = defineEndpoint({
  id: 'listMyWarnings',
  module: 'safety',
  method: 'GET',
  path: '/v1/me/warnings',
  auth: 'user',
  summary: 'Phase 15A: warnings from the moderators, newest first.',
  response: { status: 200, schema: z.strictObject({ items: z.array(Warning).max(100) }) },
});

export const acknowledgeWarning = defineEndpoint({
  id: 'acknowledgeWarning',
  module: 'safety',
  method: 'POST',
  path: '/v1/me/warnings/{id}/ack',
  auth: 'user',
  summary: 'Phase 15A: "I understand" on a warning.',
  params: z.strictObject({ id: Uuidv7 }),
  body: EmptyBody,
  response: { status: 200, schema: Warning },
  errors: ['NOT_FOUND'],
});

const AppealToken = z
  .string()
  .min(20)
  .max(100)
  .describe('The appeal-only token returned with ACCOUNT_BANNED at sign-in (30 minutes).');

export const submitAppeal = defineEndpoint({
  id: 'submitAppeal',
  module: 'safety',
  method: 'POST',
  path: '/v1/appeals',
  auth: 'public',
  summary: 'Phase 15A: appeal a ban once, with the appeal-only token.',
  description:
    'The token works only here and on `getAppealStatus`: a banned account cannot use anything ' +
    'else. One appeal per ban (APPEAL_EXISTS).',
  body: z.strictObject({ token: AppealToken, statement: z.string().trim().min(10).max(2000) }),
  response: {
    status: 201,
    schema: z.strictObject({ appealId: Uuidv7, status: z.literal('pending') }),
  },
  errors: ['SECURITY_LINK_INVALID', 'APPEAL_EXISTS', 'RATE_LIMITED'],
});

export const getAppealStatus = defineEndpoint({
  id: 'getAppealStatus',
  module: 'safety',
  method: 'POST',
  path: '/v1/appeals/status',
  auth: 'public',
  summary: 'Phase 15A: where a ban appeal stands (with the appeal-only token).',
  body: z.strictObject({ token: AppealToken }),
  response: {
    status: 200,
    schema: z.strictObject({
      status: z.enum(['none', 'pending', 'upheld', 'overturned']),
      decidedAt: Timestamp.nullable(),
    }),
  },
  errors: ['SECURITY_LINK_INVALID', 'RATE_LIMITED'],
});

export const getMyVerificationRequest = defineEndpoint({
  id: 'getMyVerificationRequest',
  module: 'safety',
  method: 'GET',
  path: '/v1/me/verification-request',
  auth: 'user',
  summary: 'Phase 15A: an open request from the moderators for a short live face check.',
  description:
    'While open, the profile is hidden. The face check (startFaceCheck) must pass before ' +
    '`dueAt`. It is never matched against the profile photos: a Path 2 account is matched ' +
    'against its reference photo; any other account passes the live check and then waits ' +
    '(`in_review`) while a moderator compares it by eye.',
  response: {
    status: 200,
    schema: z.strictObject({
      request: z
        .strictObject({
          requestId: Uuidv7,
          status: z.enum(['open', 'in_review', 'passed', 'failed', 'expired']),
          dueAt: Timestamp,
        })
        .nullable(),
    }),
  },
});

// --- Phase 15A, Stage 5: grievances and takedowns (ADR 0037) -----------------------------

export const GrievanceKind = z.enum([
  'intimate_image',
  'impersonation',
  'takedown_order',
  'urgent',
  'privacy',
  'account',
  'other',
]);

export const submitGrievance = defineEndpoint({
  id: 'submitGrievance',
  module: 'safety',
  method: 'POST',
  path: '/v1/public/grievances',
  auth: 'public',
  summary: 'Phase 15A: the public grievance and takedown form (no account needed).',
  description:
    'Turnstile-protected and rate-limited per address. Acknowledged at once by email with a ' +
    'reference. Intimate images and impersonation naming a Vouch profile are disabled at once ' +
    '(as an in-app report, `via: public_form`) and handled within `NCII_ACTION_HOURS` (2 h); a ' +
    'takedown order within `TAKEDOWN_ORDER_HOURS` (3 h); urgent within `URGENT_COMPLAINT_HOURS` ' +
    '(36 h); the rest within `GRIEVANCE_RESOLVE_DAYS` (7 days).',
  body: z.strictObject({
    kind: GrievanceKind,
    email: z.email().max(254),
    name: z.string().trim().max(100).optional(),
    target: z
      .string()
      .trim()
      .max(300)
      .optional()
      .describe('The profile concerned: its link or id, if known.'),
    description: z.string().trim().min(10).max(4000),
    orderReference: z.string().trim().max(200).optional(),
    turnstileToken: z.string().min(1).max(2048),
  }),
  response: {
    status: 201,
    schema: z.strictObject({
      reference: z.string().regex(/^G-[A-Z0-9]{8}$/),
      acknowledged: z.boolean(),
      resolveDueAt: Timestamp,
    }),
  },
  errors: ['CAPTCHA_FAILED', 'RATE_LIMITED', 'VALIDATION_FAILED'],
});

export const safetyEndpoints = [
  submitGrievance,
  listMyWarnings,
  acknowledgeWarning,
  submitAppeal,
  getAppealStatus,
  getMyVerificationRequest,
  createIdDocumentUploads,
  getVerificationStatus,
  createReferencePhotoUpload,
  submitReferencePhoto,
  uploadVerificationImage,
  startFaceCheck,
  completeFaceCheck,
  createFaceCheckWebLink,
  startFaceCheckFromLink,
  completeFaceCheckFromLink,
  blockUser,
  reportUser,
  reportContent,
  createIdCardUploads,
  submitIdCard,
  listMyBlocks,
  unblockUser,
];
