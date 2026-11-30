// @ts-check
import { z } from 'zod';
import { ImageContentType, MAX_UPLOAD_BYTES } from '../common/codes.js';
import { PhotoUrls } from '../common/entities.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 15B — the club feed (ADRs 0043–0046). Club and post responses describe the club only:
 * they never contain a user id, public id, name, photo or profile of whoever posted
 * (owner rule: posters are anonymous to users, known to Vouch).
 */

export const ClubCategory = z.enum([
  'debate',
  'dance',
  'music',
  'drama',
  'tech',
  'sports',
  'cultural',
  'literary',
  'social_service',
  'other',
]);

/** An https link with its domain, which clients always show next to it. */
export const ShownLink = z.strictObject({
  url: z.url({ protocol: /^https$/ }).max(300),
  host: z.string().min(1).max(253),
});

/** How a club appears to users: the club, never a person. */
export const ClubSummary = z.strictObject({
  clubId: Uuidv7,
  name: z.string().min(1).max(80),
  category: ClubCategory,
  collegeName: z.string().max(200).nullable().describe('Null for the official Vouch club.'),
  official: z.boolean().describe('The official Vouch club (staff).'),
  logo: PhotoUrls.nullable(),
});

export const ClubView = z.strictObject({
  ...ClubSummary.shape,
  about: z.string().max(1000),
  instagram: ShownLink.nullable(),
  website: ShownLink.nullable(),
  muted: z.boolean().describe('Whether I chose "Hide this club".'),
});

const UploadTarget = z.strictObject({
  uploadId: Uuidv7,
  url: z.url({ protocol: /^https?$/ }),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: Timestamp,
});

const ImageFile = z.strictObject({
  contentType: ImageContentType,
  sizeBytes: z.int().min(1).max(MAX_UPLOAD_BYTES),
});

const Https = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/[^\s]+$/, 'must be an https:// link');

export const ClubAccessRequest = z.strictObject({
  requestId: Uuidv7,
  kind: z.enum(['new', 'renewal']),
  status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']),
  club: z
    .strictObject({ clubId: Uuidv7.nullable(), name: z.string().max(80) })
    .describe('The club, or the proposed new club (no id until approved).'),
  decisionReason: z.string().max(500).nullable().describe('Shown to the requester.'),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const ClubGrant = z.strictObject({
  grantId: Uuidv7,
  club: ClubSummary,
  expiresAt: Timestamp,
  renewable: z.boolean().describe('Within the renewal window (30 days before expiry).'),
});

export const listClubs = defineEndpoint({
  id: 'listClubs',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs',
  auth: 'user',
  summary: 'Phase 15B: the active clubs of my college (for the club access request).',
  query: z.strictObject({ ...PageQuery.shape, q: z.string().trim().max(80).optional() }),
  response: { status: 200, schema: page(ClubSummary) },
  errors: ['FEATURE_DISABLED'],
});

export const getClub = defineEndpoint({
  id: 'getClub',
  module: 'clubs',
  method: 'GET',
  path: '/v1/clubs/{id}',
  auth: 'user',
  summary: 'Phase 15B: a club page (the club, never its posters).',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: ClubView },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const createClubAccessUpload = defineEndpoint({
  id: 'createClubAccessUpload',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/uploads',
  auth: 'user',
  summary: 'Phase 15B: an upload for a club access request: the proof (private) or a new logo.',
  description:
    'A proof is private: never processed or published, stored sealed and deleted 30 days after ' +
    'the decision. Confirm it with `POST /v1/media/uploads/{id}/confirm`.',
  body: z.strictObject({ purpose: z.enum(['club_proof', 'club_logo']), file: ImageFile }),
  response: { status: 201, schema: UploadTarget },
  errors: ['FORBIDDEN', 'PHOTO_LIMIT_REACHED', 'FILE_TOO_LARGE', 'FEATURE_DISABLED'],
});

export const requestClubAccess = defineEndpoint({
  id: 'requestClubAccess',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/requests',
  auth: 'user',
  summary: 'Phase 15B: ask to post for a club of my college (staff decide).',
  description:
    'For an existing club of my college (`clubId`) or a new one (`proposed`). One open request ' +
    'per person. Only students of the club’s college. The club posting guidelines version must ' +
    'be the current one. The faculty coordinator’s details are sealed and seen only by staff.',
  body: z
    .strictObject({
      clubId: Uuidv7.optional(),
      proposed: z
        .strictObject({
          name: z.string().trim().min(2).max(80),
          category: ClubCategory,
          about: z.string().trim().max(1000).default(''),
          logoUploadId: Uuidv7.optional(),
        })
        .optional(),
      roleInClub: z.string().trim().min(2).max(80),
      clubLink: Https.describe("The club's Instagram or website."),
      coordinatorName: z.string().trim().min(2).max(100),
      coordinatorEmail: z.email().max(254),
      proofUploadId: Uuidv7.optional(),
      guidelinesVersion: z.string().min(1).max(40),
      turnstileToken: z.string().min(1).max(2048),
    })
    .refine((b) => (b.clubId === undefined) !== (b.proposed === undefined), {
      message: 'give either clubId or proposed',
    }),
  response: { status: 201, schema: ClubAccessRequest },
  errors: [
    'CAPTCHA_FAILED',
    'CLUB_REQUEST_OPEN',
    'CLUB_WRONG_COLLEGE',
    'CLUB_POSTERS_FULL',
    'NOT_FOUND',
    'FORBIDDEN',
    'LINK_NOT_ALLOWED',
    'RATE_LIMITED',
    'CONFLICT',
    'FEATURE_DISABLED',
  ],
});

export const renewClubAccess = defineEndpoint({
  id: 'renewClubAccess',
  module: 'clubs',
  method: 'POST',
  path: '/v1/club-access/renewals',
  auth: 'user',
  summary: 'Phase 15B: renew a grant in its last 30 days (a short request; staff decide).',
  body: z.strictObject({
    grantId: Uuidv7,
    roleInClub: z.string().trim().min(2).max(80),
    guidelinesVersion: z.string().min(1).max(40),
  }),
  response: { status: 201, schema: ClubAccessRequest },
  errors: ['NOT_FOUND', 'CLUB_REQUEST_OPEN', 'CONFLICT', 'FORBIDDEN', 'FEATURE_DISABLED'],
});

export const getMyClubAccess = defineEndpoint({
  id: 'getMyClubAccess',
  module: 'clubs',
  method: 'GET',
  path: '/v1/me/club-access',
  auth: 'user',
  summary: 'Phase 15B: my club access requests (with the reasons) and active grants.',
  response: {
    status: 200,
    schema: z.strictObject({
      requests: z.array(ClubAccessRequest).max(50),
      grants: z.array(ClubGrant).max(20),
      guidelinesVersion: z.string().max(40).describe('The version a new request must accept.'),
      eligible: z
        .enum(['ok', 'not_active', 'graduation_lapsed'])
        .describe('Whether I may ask for club access now.'),
    }),
  },
  errors: ['FEATURE_DISABLED'],
});

export const clubsEndpoints = [
  listClubs,
  getClub,
  createClubAccessUpload,
  requestClubAccess,
  renewClubAccess,
  getMyClubAccess,
];
