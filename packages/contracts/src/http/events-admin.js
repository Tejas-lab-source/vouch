// @ts-check
import { z } from 'zod';
import {
  EVENT_LIMITS,
  EventHostType,
  EventStatus,
  EventTier,
  HostApplicationStatus,
} from '../common/events.js';
import { PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 23 admin routes (ADRs 0105, 0106, 0110, 0111). Owned by the admin module's routes; every
 * action is audited in the same transaction. The address access log is the only admin read of
 * private-venue data and never contains the address itself.
 */

const Id = Uuidv7;
const Reason = z.string().trim().min(1).max(500);
const CategoryKey = z.string().regex(/^[a-z][a-z_]{2,39}$/);

export const AdminHostApplication = z.strictObject({
  applicationId: Id,
  userId: PublicUserId,
  hostType: EventHostType,
  status: HostApplicationStatus,
  bio: z.string().max(EVENT_LIMITS.bioMax),
  categories: z.array(z.string()).max(EVENT_LIMITS.categoriesPerHost),
  agreementVersion: z.string().max(40),
  organisation: z
    .strictObject({
      name: z.string().max(120),
      contact: z.string().max(200),
      registration: z.string().max(500).nullable(),
      hasDocument: z.boolean(),
    })
    .nullable(),
  eligibility: z.strictObject({
    verified: z.boolean(),
    face: z.boolean(),
    phone: z.boolean(),
    accountAgeDays: z.int().min(0),
    goodStanding: z.boolean(),
  }),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
  decisionReason: z.string().max(500).nullable(),
});

export const adminListHostApplications = defineEndpoint({
  id: 'adminListHostApplications',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/host-applications',
  auth: 'admin',
  summary: 'Phase 23: host applications, oldest first.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: HostApplicationStatus.default('pending'),
  }),
  response: { status: 200, schema: page(AdminHostApplication) },
});

export const adminDecideHostApplication = defineEndpoint({
  id: 'adminDecideHostApplication',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/events/host-applications/{id}/decision',
  auth: 'admin',
  summary: 'Phase 23: approve, decline (with a reason) or ask for more information.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: Id }),
  body: z.discriminatedUnion('decision', [
    z.strictObject({ decision: z.literal('approve') }),
    z.strictObject({ decision: z.literal('decline'), reason: Reason }),
    z.strictObject({ decision: z.literal('needs_info'), reason: Reason }),
  ]),
  response: { status: 200, schema: AdminHostApplication },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const adminGetHostApplicationDocument = defineEndpoint({
  id: 'adminGetHostApplicationDocument',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/host-applications/{id}/document',
  auth: 'admin',
  summary: 'Phase 23 follow-up: an organiser document, decrypted for review. Logged.',
  description:
    'Each view writes `platform.pii_access_log` (purpose `event_host_review`) and the audit log. ' +
    'The document is never served publicly; it is deleted EVENTS_DOCUMENT_RETENTION_DAYS after ' +
    'the decision.',
  params: z.strictObject({ id: Id }),
  response: {
    status: 200,
    schema: z.strictObject({
      document: z
        .strictObject({
          contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
          base64: z.string().max(16_000_000),
        })
        .nullable(),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const AdminEventApproval = z.strictObject({
  eventId: Id,
  title: z.string().max(EVENT_LIMITS.titleMax),
  description: z.string().max(EVENT_LIMITS.descriptionMax),
  rules: z.string().max(EVENT_LIMITS.rulesMax),
  category: z.string(),
  tier: EventTier,
  status: EventStatus,
  startsAt: Timestamp,
  endsAt: Timestamp,
  area: z.string(),
  city: z.string(),
  venueType: z.enum(['public', 'private']),
  capacity: z.int(),
  alcohol: z.boolean(),
  womenOnly: z.boolean(),
  costKind: z.enum(['free', 'at_venue', 'upfront']),
  host: z.strictObject({
    userId: PublicUserId,
    hostType: EventHostType,
    eventsHosted: z.int().min(0),
    ratingAverage: z.number().nullable(),
    ratingCount: z.int().min(0),
    upheldReports: z.int().min(0),
    onProbation: z.boolean(),
  }),
  createdAt: Timestamp,
  reviewNote: z.string().max(500).nullable(),
});

export const adminListEventApprovals = defineEndpoint({
  id: 'adminListEventApprovals',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/approvals',
  auth: 'admin',
  summary: 'Phase 23: events waiting for an admin, high-risk first, then oldest.',
  query: z.strictObject({ ...PageQuery.shape, tier: EventTier.optional() }),
  response: { status: 200, schema: page(AdminEventApproval) },
});

export const adminDecideEvent = defineEndpoint({
  id: 'adminDecideEvent',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/events/{id}/decision',
  auth: 'admin',
  summary: 'Phase 23: approve, reject (reason) or request changes (reason).',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: Id }),
  body: z.discriminatedUnion('decision', [
    z.strictObject({ decision: z.literal('approve') }),
    z.strictObject({ decision: z.literal('reject'), reason: Reason }),
    z.strictObject({ decision: z.literal('request_changes'), reason: Reason }),
  ]),
  response: { status: 200, schema: AdminEventApproval },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const adminCancelEvent = defineEndpoint({
  id: 'adminCancelEvent',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/events/{id}/cancel',
  auth: 'admin',
  summary: 'Phase 23: cancel any event (attendees are told); pauses nothing else.',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: Id }),
  body: z.strictObject({ reason: Reason }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const AdminRatingFlag = z.strictObject({
  flagId: Id,
  eventId: Id.nullable(),
  hostId: PublicUserId,
  kind: z.enum(['felt_unsafe', 'low_rating', 'upheld_reports']),
  stars: z.int().min(1).max(5).nullable(),
  note: z.string().max(EVENT_LIMITS.noteMax).nullable(),
  status: z.enum(['open', 'resolved']),
  createdAt: Timestamp,
});

export const adminListRatingFlags = defineEndpoint({
  id: 'adminListEventRatingFlags',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/rating-flags',
  auth: 'admin',
  summary: 'Phase 23: "felt unsafe" ratings and host pauses waiting for review.',
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['open', 'resolved']).default('open'),
  }),
  response: { status: 200, schema: page(AdminRatingFlag) },
});

export const adminResolveRatingFlag = defineEndpoint({
  id: 'adminResolveEventRatingFlag',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/events/rating-flags/{id}/resolve',
  auth: 'admin',
  summary: 'Phase 23: close a flag, optionally pausing the host (feature `events_host`).',
  idempotency: 'path',
  idempotencyField: 'id',
  params: z.strictObject({ id: Id }),
  body: z.strictObject({ note: Reason, pauseHost: z.boolean() }),
  response: { status: 200, schema: AdminRatingFlag },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const AdminEventCategory = z.strictObject({
  key: CategoryKey,
  label: z.string().min(1).max(60),
  labelHi: z.string().min(1).max(60).nullable(),
  emoji: z.string().min(1).max(8),
  tier: EventTier,
  enabled: z.boolean(),
  sortOrder: z.int().min(0).max(1000),
});

export const adminListEventCategories = defineEndpoint({
  id: 'adminListEventCategories',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/categories',
  auth: 'admin',
  summary: 'Phase 23: the category catalog with risk tiers.',
  response: { status: 200, schema: z.strictObject({ items: z.array(AdminEventCategory) }) },
});

export const adminPutEventCategory = defineEndpoint({
  id: 'adminPutEventCategory',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/events/categories/{key}',
  auth: 'admin',
  summary:
    'Phase 23: create or change a category. A category never changes tier once it has events.',
  params: z.strictObject({ key: CategoryKey }),
  body: AdminEventCategory.omit({ key: true }),
  response: { status: 200, schema: AdminEventCategory },
  errors: ['CONFLICT'],
});

export const AdminLocality = z.strictObject({
  id: Id,
  city: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  enabled: z.boolean(),
});

export const adminListLocalities = defineEndpoint({
  id: 'adminListEventLocalities',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/localities',
  auth: 'admin',
  summary: 'Phase 23: admin-managed areas per city.',
  query: z.strictObject({ ...PageQuery.shape, city: z.string().max(80).optional() }),
  response: { status: 200, schema: page(AdminLocality) },
});

export const adminPutLocality = defineEndpoint({
  id: 'adminPutEventLocality',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/events/localities/{id}',
  auth: 'admin',
  summary: 'Phase 23: create or change an area (the id is chosen by the caller).',
  params: z.strictObject({ id: Id }),
  body: AdminLocality.omit({ id: true }),
  response: { status: 200, schema: AdminLocality },
  errors: ['CONFLICT'],
});

export const AdminAddressAccess = z.strictObject({
  accessId: Id,
  eventId: Id,
  userId: PublicUserId,
  role: z.enum(['host', 'attendee']),
  at: Timestamp,
});

export const adminListAddressAccess = defineEndpoint({
  id: 'adminListEventAddressAccess',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/events/{id}/address-access',
  auth: 'admin',
  summary: 'Phase 23: who opened a private address and when (never the address).',
  params: z.strictObject({ id: Id }),
  query: PageQuery,
  response: { status: 200, schema: page(AdminAddressAccess) },
  errors: ['NOT_FOUND'],
});

export const eventsAdminEndpoints = [
  adminListHostApplications,
  adminDecideHostApplication,
  adminGetHostApplicationDocument,
  adminListEventApprovals,
  adminDecideEvent,
  adminCancelEvent,
  adminListRatingFlags,
  adminResolveRatingFlag,
  adminListEventCategories,
  adminPutEventCategory,
  adminListLocalities,
  adminPutLocality,
  adminListAddressAccess,
];
