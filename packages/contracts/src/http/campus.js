// @ts-check
import { z } from 'zod';
import { CollegeId, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 26 (stage A): the student's college and campus. The college comes from the verified
 * email domain; a college with more than one campus (JIIT: Sector 62 / Sector 128) asks the
 * student once. Later changes are a request an admin approves. Behind `college_hub.v1`.
 */

export const CampusId = z.uuid().describe('Campus id. Campuses are not personal data.');

export const Campus = z.strictObject({
  id: CampusId,
  name: z.string().min(1).max(80),
  slug: z.string().min(1).max(60),
});

const CampusRequestStatus = z.enum(['pending', 'approved', 'rejected', 'cancelled']);

const MyCampusRequest = z.strictObject({
  id: Uuidv7,
  toCampus: Campus,
  status: CampusRequestStatus,
  createdAt: Timestamp,
});

export const CampusContext = z.strictObject({
  cluster: z.strictObject({ id: z.uuid(), name: z.string().max(120).nullable() }),
  college: z.strictObject({
    id: CollegeId,
    name: z.string().max(200),
    shortName: z.string().max(40).nullable(),
  }),
  campus: Campus.nullable().describe('Null until the student picks one (multi-campus colleges).'),
  campuses: z.array(Campus).max(50),
  needsCampus: z.boolean().describe('True when the picker must be shown (once).'),
  label: z.string().max(140).describe('"{short_name} · {campus}", or the short name alone.'),
  pendingRequest: MyCampusRequest.nullable(),
});

export const getMyCampus = defineEndpoint({
  id: 'getMyCampus',
  module: 'identity',
  method: 'GET',
  path: '/v1/me/campus',
  auth: 'user',
  summary: 'Phase 26: my college, my campus, and whether the campus picker must be shown.',
  response: { status: 200, schema: CampusContext },
  errors: ['FEATURE_DISABLED'],
});

export const setMyCampus = defineEndpoint({
  id: 'setMyCampus',
  module: 'identity',
  method: 'PUT',
  path: '/v1/me/campus',
  auth: 'user',
  summary: 'Phase 26: pick my campus (once). Later changes need an admin-approved request.',
  description:
    'Allowed only while `needsCampus` is true (CONFLICT otherwise). The campus must belong to ' +
    "the student's college (VALIDATION_FAILED otherwise).",
  body: z.strictObject({ campusId: CampusId }),
  response: { status: 200, schema: CampusContext },
  errors: ['FEATURE_DISABLED', 'CONFLICT', 'VALIDATION_FAILED'],
});

export const requestCampusChange = defineEndpoint({
  id: 'requestCampusChange',
  module: 'identity',
  method: 'POST',
  path: '/v1/me/campus/change-requests',
  auth: 'user',
  summary: 'Phase 26: ask to move to another campus of my college (an admin approves).',
  description:
    'One pending request at a time (CONFLICT), at most 3 a month (RATE_LIMITED). The campus ' +
    "must be another campus of the student's college.",
  body: z.strictObject({ campusId: CampusId, reason: z.string().trim().max(500).default('') }),
  response: { status: 200, schema: CampusContext },
  errors: ['FEATURE_DISABLED', 'CONFLICT', 'VALIDATION_FAILED', 'RATE_LIMITED'],
});

export const cancelCampusChange = defineEndpoint({
  id: 'cancelCampusChange',
  module: 'identity',
  method: 'DELETE',
  path: '/v1/me/campus/change-requests',
  auth: 'user',
  summary: 'Phase 26: withdraw my pending campus change request. Idempotent.',
  response: { status: 200, schema: CampusContext },
  errors: ['FEATURE_DISABLED'],
});

export const AdminCampusRequestRow = z.strictObject({
  id: Uuidv7,
  userId: PublicUserId,
  college: z.string().max(200),
  fromCampus: z.string().max(80).nullable(),
  toCampus: z.string().max(80),
  reason: z.string().max(500),
  status: CampusRequestStatus,
  note: z.string().max(500).nullable(),
  createdAt: Timestamp,
  reviewedAt: Timestamp.nullable(),
});

export const adminListCampusRequests = defineEndpoint({
  id: 'adminListCampusRequests',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/campus-requests',
  auth: 'admin',
  summary: 'Phase 26: campus change requests to review.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
  }),
  response: { status: 200, schema: page(AdminCampusRequestRow) },
});

export const adminDecideCampusRequest = defineEndpoint({
  id: 'adminDecideCampusRequest',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/campus-requests/{id}/decision',
  auth: 'admin',
  summary: "Phase 26: approve (the student's campus changes) or reject a campus change request.",
  params: z.strictObject({ id: Uuidv7 }),
  idempotency: 'path',
  idempotencyField: 'id',
  body: z.strictObject({
    decision: z.enum(['approved', 'rejected']),
    note: z.string().trim().max(500).optional(),
  }),
  response: { status: 200, schema: AdminCampusRequestRow },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const campusEndpoints = [
  getMyCampus,
  setMyCampus,
  requestCampusChange,
  cancelCampusChange,
  adminListCampusRequests,
  adminDecideCampusRequest,
];
