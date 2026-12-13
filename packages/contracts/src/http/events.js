// @ts-check
import { z } from 'zod';
import {
  EVENT_LIMITS,
  EventAudience,
  EventCost,
  EventHostType,
  EventJoinStatus,
  EventRatingTag,
  EventSection,
  EventStatus,
  EventTier,
  EventVenueType,
  HostApplicationStatus,
  eventText,
} from '../common/events.js';
import { ImageContentType, MAX_UPLOAD_BYTES } from '../common/codes.js';
import { PublicUserId, Timestamp, UploadId, Uuidv7 } from '../common/ids.js';
import { ProfileCard, SizedPhotoUrls } from '../common/entities.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 23: Events (ADRs 0103 to 0112). Routes under `/v1/events/*` and `/v1/me/host*` log no
 * request line, query, body or validation value (the whole route is sensitive: a private venue's
 * address travels here). `GET /v1/events/{eventId}/address` is the only route that returns an
 * exact private address. Every route answers `FEATURE_DISABLED` while `events.v1` is off, and a
 * category in a tier whose flag is off is `NOT_FOUND` everywhere.
 */

export const EventId = Uuidv7.describe('Event id (UUIDv7, chosen by the client when creating).');
const LocalityId = Uuidv7.describe('Locality id (UUIDv7).');

export const EventCategoryInfo = z.strictObject({
  key: z.string().regex(/^[a-z][a-z_]{2,39}$/),
  label: z.string().min(1).max(60),
  emoji: z.string().min(1).max(8),
  tier: EventTier,
  available: z.boolean().describe('False when the tier flag is off or you may not host it.'),
});

export const EventLocality = z.strictObject({
  id: LocalityId,
  city: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
});

export const HostBadge = z.enum(['student_host', 'verified_organiser']);

export const HostApplication = z.strictObject({
  applicationId: Uuidv7,
  hostType: EventHostType,
  status: HostApplicationStatus,
  decisionReason: z.string().max(500).nullable().describe('Shown to the applicant.'),
  createdAt: Timestamp,
  decidedAt: Timestamp.nullable(),
});

export const EventHostStatus = z.strictObject({
  enabled: z.boolean().describe('False while `events.v1` is off for you.'),
  isHost: z.boolean(),
  hostType: EventHostType.nullable(),
  paused: z.boolean().describe('Hosting is restricted; upcoming events were cancelled.'),
  categories: z.array(z.string()).max(EVENT_LIMITS.categoriesPerHost),
  eventsHosted: z.int().min(0),
  onProbation: z.boolean().describe('The first three events need approval.'),
  application: HostApplication.nullable(),
  eligibility: z
    .strictObject({
      eligible: z.boolean(),
      missing: z.array(z.enum(['verified', 'face', 'phone', 'account_age', 'good_standing'])),
    })
    .describe('What the applicant still needs; never other people`s data.'),
  agreementVersion: z.string().max(40),
});

export const getEventsConfig = defineEndpoint({
  id: 'getEventsConfig',
  module: 'events',
  method: 'GET',
  path: '/v1/events/config',
  auth: 'user',
  summary: 'Phase 23: what the Events tab may offer you (flags, categories, localities).',
  description:
    "Categories of a tier whose flag is off are not listed. `localities` are your college's " +
    'city first. Emergency numbers come from configuration.',
  response: {
    status: 200,
    schema: z.strictObject({
      enabled: z.boolean(),
      privateVenues: z.boolean(),
      trips: z.boolean(),
      categories: z.array(EventCategoryInfo).max(60),
      localities: z.array(EventLocality).max(500),
      defaultCity: z.string().max(80).nullable(),
      emergency: z
        .array(z.strictObject({ label: z.string().max(60), number: z.string().max(20) }))
        .max(10),
      paymentNotice: z.string().max(200),
      hideFromFeed: z.boolean(),
      limits: z.strictObject({
        titleMax: z.int(),
        descriptionMax: z.int(),
        rulesMax: z.int(),
        capacityMax: z.int(),
        ratingDays: z.int(),
        addressRevealHours: z.int(),
      }),
    }),
  },
});

export const getEventHost = defineEndpoint({
  id: 'getEventHost',
  module: 'events',
  method: 'GET',
  path: '/v1/me/host',
  auth: 'user',
  summary: 'Phase 23: your host status, application and what is missing to apply.',
  response: { status: 200, schema: EventHostStatus },
});

export const applyAsHost = defineEndpoint({
  id: 'applyAsHost',
  module: 'events',
  method: 'POST',
  path: '/v1/me/host-application',
  auth: 'user',
  summary: 'Phase 23: apply to host events (stores the Host Agreement version).',
  description:
    'Verified Organisers add the organisation details; the optional document is uploaded first ' +
    'with `POST /v1/events/uploads` (purpose `event_organiser_doc`) and confirmed. It is never ' +
    'processed or published: it is stored sealed in private storage, shown only to staff (each ' +
    'view logged) and deleted after the decision (EVENTS_DOCUMENT_RETENTION_DAYS).',
  idempotency: 'header',
  body: z
    .strictObject({
      hostType: EventHostType,
      bio: eventText(EVENT_LIMITS.bioMax),
      categories: z
        .array(z.string().regex(/^[a-z][a-z_]{2,39}$/))
        .min(1)
        .max(EVENT_LIMITS.categoriesPerHost),
      agreementVersion: z.string().min(1).max(40),
      accepted: z.literal(true),
      organisation: z
        .strictObject({
          name: eventText(120),
          contact: eventText(200),
          registration: z.string().trim().max(500).optional(),
          documentUploadId: UploadId.optional(),
        })
        .optional(),
    })
    .refine((b) => (b.hostType === 'verified_organiser') === (b.organisation !== undefined), {
      message: 'Organisation details are required for a Verified Organiser, and only for one.',
    }),
  response: { status: 200, schema: HostApplication },
  errors: [
    'FEATURE_DISABLED',
    'EVENT_HOST_INELIGIBLE',
    'CONFLICT',
    'FEATURE_RESTRICTED',
    'UPLOAD_NOT_UPLOADED',
  ],
});

export const createEventUpload = defineEndpoint({
  id: 'createEventUpload',
  module: 'events',
  method: 'POST',
  path: '/v1/events/uploads',
  auth: 'user',
  summary: 'Phase 23 follow-up: an upload for an event cover (hosts) or an organiser document.',
  description:
    'Confirm it with `POST /v1/media/uploads/{id}/confirm`. A cover (`event_cover`) is checked ' +
    'like a profile photo; an event using it waits in `pending_moderation` until the check passes ' +
    '(a rejected or failed check sends it back with `changes_requested`). An organiser document ' +
    '(`event_organiser_doc`) is private: never processed or published.',
  body: z.strictObject({
    purpose: z.enum(['event_cover', 'event_organiser_doc']),
    file: z.strictObject({
      contentType: ImageContentType,
      sizeBytes: z.int().min(1).max(MAX_UPLOAD_BYTES),
    }),
  }),
  response: {
    status: 201,
    schema: z.strictObject({
      uploadId: Uuidv7,
      url: z.url({ protocol: /^https?$/ }),
      method: z.literal('PUT'),
      headers: z.record(z.string(), z.string()),
      expiresAt: Timestamp,
    }),
  },
  errors: [
    'FEATURE_DISABLED',
    'EVENT_HOST_REQUIRED',
    'EVENT_HOST_INELIGIBLE',
    'FEATURE_RESTRICTED',
    'PHOTO_LIMIT_REACHED',
    'FILE_TOO_LARGE',
  ],
});

export const EventSettings = z.strictObject({
  hideFromFeed: z.boolean().describe('Do not show event cards in my feed.'),
  trustedContact: z
    .strictObject({ name: z.string().max(80), contact: z.string().max(120) })
    .nullable()
    .describe('Optional person to share plans with (kept encrypted, deleted with the account).'),
});

export const getEventSettings = defineEndpoint({
  id: 'getEventSettings',
  module: 'events',
  method: 'GET',
  path: '/v1/me/event-settings',
  auth: 'user',
  summary: 'Phase 23: feed preference and trusted contact.',
  response: { status: 200, schema: EventSettings },
});

export const putEventSettings = defineEndpoint({
  id: 'putEventSettings',
  module: 'events',
  method: 'PUT',
  path: '/v1/me/event-settings',
  auth: 'user',
  summary: 'Phase 23: change the feed preference and trusted contact.',
  body: EventSettings,
  response: { status: 200, schema: EventSettings },
});

const EventCardSchema = z.strictObject({
  eventId: EventId,
  title: z.string().max(EVENT_LIMITS.titleMax),
  category: z.string(),
  emoji: z.string().max(8),
  tier: EventTier,
  startsAt: Timestamp,
  endsAt: Timestamp,
  area: z.string().max(80),
  city: z.string().max(80),
  cost: EventCost,
  womenOnly: z.boolean(),
  alcohol: z.boolean(),
  minAge: z.int().nullable(),
  badge: HostBadge,
  goingCount: z.int().min(0),
  capacity: z.int().min(1),
  full: z.boolean(),
  coverUrl: z.string().max(500).nullable(),
  cover: SizedPhotoUrls.nullable().describe('Phase 25: the 400 and 1080 px cover, with its size.'),
  audience: EventAudience.describe('Phase 25: "my_college" shows a lock on the card.'),
  mine: z.boolean().describe('You host it.'),
  join: EventJoinStatus.nullable().describe('Your request, if any.'),
  clubEvent: z.boolean().describe('A club announcement shown read-only.'),
  clubId: Uuidv7.optional().describe(
    'Phase 26: the club this event is for; its page names the club, never the student host.',
  ),
  status: EventStatus.optional().describe('Only for your own events.'),
});
export const EventCard = EventCardSchema;

const EventHost = z.strictObject({
  userId: PublicUserId,
  name: z.string().max(80),
  badge: HostBadge,
  ratingAverage: z.number().min(1).max(5).nullable(),
  eventsHosted: z.int().min(0),
});

export const EventDetail = EventCardSchema.extend({
  description: z.string().max(EVENT_LIMITS.descriptionMax),
  rules: z.string().max(EVENT_LIMITS.rulesMax),
  venueType: EventVenueType,
  address: z
    .string()
    .max(EVENT_LIMITS.addressMax)
    .nullable()
    .describe('Public venues only. A private venue shows area and city.'),
  addressAvailableAt: Timestamp.nullable().describe(
    'Private venues: when the host and approved attendees can open the address.',
  ),
  audience: EventAudience,
  autoApprove: z.boolean(),
  host: EventHost,
  paymentNotice: z.string().max(200).nullable().describe('Present on every paid event.'),
  safetyTips: z.boolean().describe('Show the safety tips before the first request (high-risk).'),
  emergency: z.array(z.strictObject({ label: z.string(), number: z.string() })).max(10),
  canRate: z.boolean(),
  rated: z.boolean(),
  reviewNote: z.string().max(500).nullable().describe('Host only: why it was held or rejected.'),
});

/**
 * Phase 26: the detail of `getEventV2` / `updateEventV2` / `createClubEvent`. The v1 shape keeps a
 * host on every event, so v1 never returns a club event (`NOT_FOUND`); v2 may.
 */
export const EventDetailV2 = EventDetail.extend({
  host: EventHost.nullable().describe(
    'Phase 26: null for a club event (`clubId`); the club is shown instead.',
  ),
});

const EventInputBase = z.strictObject({
  title: eventText(EVENT_LIMITS.titleMax),
  category: z.string().regex(/^[a-z][a-z_]{2,39}$/),
  description: eventText(EVENT_LIMITS.descriptionMax),
  rules: eventText(EVENT_LIMITS.rulesMax),
  startsAt: Timestamp,
  endsAt: Timestamp,
  venueType: EventVenueType,
  localityId: LocalityId,
  address: eventText(EVENT_LIMITS.addressMax).describe(
    'Public venue: shown to everyone. Private venue: encrypted, shown only to the host and approved attendees in the reveal window.',
  ),
  capacity: z.int().min(2).max(EVENT_LIMITS.capacityMax),
  cost: EventCost,
  alcohol: z.boolean(),
  minAge: z.int().min(EVENT_LIMITS.minAgeMin).max(EVENT_LIMITS.minAgeMax).nullable(),
  womenOnly: z.boolean(),
  audience: EventAudience,
  autoApprove: z.boolean(),
  coverUploadId: UploadId.nullable()
    .optional()
    .describe(
      'A confirmed `event_cover` upload (`POST /v1/events/uploads`). Null removes the cover; ' +
        'left out on an edit, the current cover stays.',
    ),
});

export const EventInput = EventInputBase.refine((b) => b.endsAt > b.startsAt, {
  message: 'The event must end after it starts.',
  path: ['endsAt'],
})
  .refine((b) => !b.alcohol || b.minAge !== null, {
    message: 'An event with alcohol must state a minimum age.',
    path: ['minAge'],
  })
  .refine((b) => (b.cost.kind === 'free') === (b.cost.amountInr === null), {
    message: 'A free event has no amount; a paid one needs one.',
    path: ['cost'],
  });

export const listEvents = defineEndpoint({
  id: 'listEvents',
  module: 'events',
  method: 'GET',
  path: '/v1/events',
  auth: 'user',
  summary: 'Phase 23: upcoming events you may see (area and city only, no GPS, no distances).',
  query: z.strictObject({
    ...PageQuery.shape,
    section: EventSection.optional(),
    category: z
      .string()
      .regex(/^[a-z][a-z_]{2,39}$/)
      .optional(),
    date: z.iso.date().optional(),
    city: z.string().trim().min(1).max(80).optional(),
    localityId: LocalityId.optional(),
    cost: z.enum(['free', 'paid']).optional(),
    womenOnly: z.stringbool().optional(),
    myCollegeOnly: z.stringbool().optional(),
    myCampusOnly: z
      .stringbool()
      .optional()
      .describe(
        'Phase 26 (College Hub): events of my college at my campus, plus college-wide ones.',
      ),
  }),
  response: { status: 200, schema: page(EventCard) },
  errors: ['FEATURE_DISABLED'],
});

export const listMyEvents = defineEndpoint({
  id: 'listMyEvents',
  module: 'events',
  method: 'GET',
  path: '/v1/events/mine',
  auth: 'user',
  summary: 'Phase 23: events you host, are going to, asked to join, or went to.',
  query: z.strictObject({
    ...PageQuery.shape,
    role: z.enum(['hosting', 'going', 'requested', 'past']),
  }),
  response: { status: 200, schema: page(EventCard) },
  errors: ['FEATURE_DISABLED'],
});

export const getEvent = defineEndpoint({
  id: 'getEvent',
  module: 'events',
  method: 'GET',
  path: '/v1/events/{eventId}',
  auth: 'user',
  summary:
    'Phase 23: one event. Not visible to you (blocked, women-only, other college, flag off): NOT_FOUND.',
  description: 'A club event (Phase 26) is NOT_FOUND here; read it with `getEventV2`.',
  params: z.strictObject({ eventId: EventId }),
  response: { status: 200, schema: EventDetail },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const getEventV2 = defineEndpoint({
  id: 'getEventV2',
  module: 'events',
  method: 'GET',
  path: '/v1/events/{eventId}/v2',
  auth: 'user',
  summary: 'Phase 26: one event, including club events (`host` is null for those).',
  description: 'Same visibility rules as `getEvent`.',
  params: z.strictObject({ eventId: EventId }),
  response: { status: 200, schema: EventDetailV2 },
  errors: ['NOT_FOUND', 'FEATURE_DISABLED'],
});

export const createEvent = defineEndpoint({
  id: 'createEvent',
  module: 'events',
  method: 'POST',
  path: '/v1/events',
  auth: 'user',
  summary: 'Phase 23: create an event (hosts only). The id is the idempotency key.',
  description:
    'Text is checked (blocklist and model, fail closed), contact details and payment details are ' +
    'refused. Low-risk categories from hosts past probation go live; everything else waits for an ' +
    'admin (status `pending_approval`). A category whose tier flag is off is `NOT_FOUND`.',
  idempotency: 'body',
  idempotencyField: 'eventId',
  body: z.strictObject({ eventId: EventId, event: EventInput }),
  response: { status: 200, schema: EventDetail },
  errors: [
    'FEATURE_DISABLED',
    'EVENT_HOST_REQUIRED',
    'EVENT_TEXT_REJECTED',
    'FEATURE_RESTRICTED',
    'NOT_FOUND',
    'FORBIDDEN',
    'UPLOAD_NOT_UPLOADED',
  ],
});

export const updateEvent = defineEndpoint({
  id: 'updateEvent',
  module: 'events',
  method: 'PATCH',
  path: '/v1/events/{eventId}',
  auth: 'user',
  summary: 'Phase 23: edit your event (moderated again; big changes notify attendees).',
  description: 'A club event (Phase 26) is NOT_FOUND here; edit it with `updateEventV2`.',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({ event: EventInput }),
  response: { status: 200, schema: EventDetail },
  errors: [
    'NOT_FOUND',
    'EVENT_NOT_EDITABLE',
    'EVENT_TEXT_REJECTED',
    'FORBIDDEN',
    'UPLOAD_NOT_UPLOADED',
  ],
});

export const updateEventV2 = defineEndpoint({
  id: 'updateEventV2',
  module: 'events',
  method: 'PATCH',
  path: '/v1/events/{eventId}/v2',
  auth: 'user',
  summary: 'Phase 26: edit your event, including a club event (`host` is null for those).',
  description: 'Same rules as `updateEvent`.',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({ event: EventInput }),
  response: { status: 200, schema: EventDetailV2 },
  errors: [
    'NOT_FOUND',
    'EVENT_NOT_EDITABLE',
    'EVENT_TEXT_REJECTED',
    'FORBIDDEN',
    'UPLOAD_NOT_UPLOADED',
  ],
});

export const cancelEvent = defineEndpoint({
  id: 'cancelEvent',
  module: 'events',
  method: 'POST',
  path: '/v1/events/{eventId}/cancel',
  auth: 'user',
  summary: 'Phase 23: cancel your event; approved attendees are told.',
  idempotency: 'path',
  idempotencyField: 'eventId',
  params: z.strictObject({ eventId: EventId }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const requestJoin = defineEndpoint({
  id: 'requestEventJoin',
  module: 'events',
  method: 'POST',
  path: '/v1/events/{eventId}/join',
  auth: 'user',
  summary: 'Phase 23: ask to join (or join at once on an auto-approve public event).',
  description:
    'Full events wait on the waitlist. High-risk events need `acceptedSafetyTips: true`. ' +
    'Women-only events are `NOT_FOUND` for everyone else.',
  idempotency: 'path',
  idempotencyField: 'eventId',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({
    acceptedSafetyTips: z.boolean().optional(),
    hideMe: z.boolean().optional(),
  }),
  response: { status: 200, schema: z.strictObject({ join: EventJoinStatus }) },
  errors: ['NOT_FOUND', 'FORBIDDEN', 'FEATURE_RESTRICTED', 'CONFLICT', 'PROFILE_INCOMPLETE'],
});

export const cancelJoin = defineEndpoint({
  id: 'cancelEventJoin',
  module: 'events',
  method: 'DELETE',
  path: '/v1/events/{eventId}/join',
  auth: 'user',
  summary: 'Phase 23: withdraw your request or leave (the waitlist moves up).',
  params: z.strictObject({ eventId: EventId }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const putAttendance = defineEndpoint({
  id: 'putEventAttendance',
  module: 'events',
  method: 'PUT',
  path: '/v1/events/{eventId}/attendance',
  auth: 'user',
  summary: 'Phase 23: hide yourself from the attendee list (you are still counted).',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({ hideMe: z.boolean() }),
  response: { status: 200, schema: z.strictObject({ hideMe: z.boolean() }) },
  errors: ['NOT_FOUND'],
});

const JoinRequestItem = z.strictObject({
  userId: PublicUserId,
  status: EventJoinStatus,
  requestedAt: Timestamp,
  card: ProfileCard.nullable(),
  noShows: z.int().min(0).describe('Times this person was marked a no-show by hosts (host only).'),
});

export const listJoinRequests = defineEndpoint({
  id: 'listEventJoinRequests',
  module: 'events',
  method: 'GET',
  path: '/v1/events/{eventId}/requests',
  auth: 'user',
  summary: 'Phase 23: join requests of your event (host only).',
  params: z.strictObject({ eventId: EventId }),
  query: z.strictObject({
    ...PageQuery.shape,
    status: z.enum(['requested', 'waitlisted', 'approved', 'declined']).default('requested'),
  }),
  response: { status: 200, schema: page(JoinRequestItem) },
  errors: ['NOT_FOUND'],
});

export const decideJoinRequests = defineEndpoint({
  id: 'decideEventJoinRequests',
  module: 'events',
  method: 'POST',
  path: '/v1/events/{eventId}/requests/decision',
  auth: 'user',
  summary: 'Phase 23: approve or decline one or many requests (host only).',
  idempotency: 'header',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({
    userIds: z.array(PublicUserId).min(1).max(50),
    decision: z.enum(['approve', 'decline']),
  }),
  response: {
    status: 200,
    schema: z.strictObject({
      approved: z.int().min(0),
      declined: z.int().min(0),
      waitlisted: z.int().min(0),
      skipped: z.int().min(0),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const listAttendees = defineEndpoint({
  id: 'listEventAttendees',
  module: 'events',
  method: 'GET',
  path: '/v1/events/{eventId}/attendees',
  auth: 'user',
  summary:
    'Phase 23: who is going. The count is public; people are for the host and approved attendees.',
  params: z.strictObject({ eventId: EventId }),
  response: {
    status: 200,
    schema: z.strictObject({
      goingCount: z.int().min(0),
      attendees: z
        .array(
          z.strictObject({
            userId: PublicUserId,
            card: ProfileCard,
            attended: z.boolean().nullable(),
          }),
        )
        .max(500)
        .describe(
          'Empty unless you are the host or an approved attendee; hidden people appear only to the host.',
        ),
    }),
  },
  errors: ['NOT_FOUND'],
});

export const markAttendance = defineEndpoint({
  id: 'markEventAttendance',
  module: 'events',
  method: 'POST',
  path: '/v1/events/{eventId}/attendance',
  auth: 'user',
  summary: 'Phase 23: after the event, the host marks who came (no-shows are never public).',
  idempotency: 'header',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({
    marks: z
      .array(z.strictObject({ userId: PublicUserId, attended: z.boolean() }))
      .min(1)
      .max(500),
  }),
  response: { status: 200, schema: z.strictObject({ marked: z.int().min(0) }) },
  errors: ['NOT_FOUND', 'CONFLICT'],
});

export const removeAttendee = defineEndpoint({
  id: 'removeEventAttendee',
  module: 'events',
  method: 'DELETE',
  path: '/v1/events/{eventId}/attendees/{userId}',
  auth: 'user',
  summary: 'Phase 23: the host removes an attendee.',
  params: z.strictObject({ eventId: EventId, userId: PublicUserId }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['NOT_FOUND'],
});

export const getEventAddress = defineEndpoint({
  id: 'getEventAddress',
  module: 'events',
  method: 'GET',
  path: '/v1/events/{eventId}/address',
  auth: 'user',
  summary:
    'Phase 23: the exact address of a private venue (host and approved attendees, in the window).',
  description:
    'The only route that returns a private address. Outside the window the answer is ' +
    '`ADDRESS_NOT_AVAILABLE` with `availableAt`. Every success is logged for safety investigations. ' +
    'Never cached (`Cache-Control: no-store`).',
  params: z.strictObject({ eventId: EventId }),
  response: {
    status: 200,
    schema: z.strictObject({
      address: z.string().max(EVENT_LIMITS.addressMax),
      availableUntil: Timestamp,
    }),
  },
  errors: ['NOT_FOUND', 'ADDRESS_NOT_AVAILABLE', 'FORBIDDEN'],
});

export const rateHost = defineEndpoint({
  id: 'rateEventHost',
  module: 'events',
  method: 'POST',
  path: '/v1/events/{eventId}/ratings',
  auth: 'user',
  summary: 'Phase 23: rate the host after you attended (once, within the rating window).',
  idempotency: 'path',
  idempotencyField: 'eventId',
  params: z.strictObject({ eventId: EventId }),
  body: z.strictObject({
    stars: z.int().min(1).max(5),
    tags: z.array(EventRatingTag).max(3),
    note: z.string().trim().max(EVENT_LIMITS.noteMax).optional(),
  }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT', 'EVENT_TEXT_REJECTED'],
});

export const eventsEndpoints = [
  getEventsConfig,
  getEventHost,
  applyAsHost,
  createEventUpload,
  getEventSettings,
  putEventSettings,
  listEvents,
  listMyEvents,
  getEvent,
  getEventV2,
  createEvent,
  updateEvent,
  updateEventV2,
  cancelEvent,
  requestJoin,
  cancelJoin,
  putAttendance,
  listJoinRequests,
  decideJoinRequests,
  listAttendees,
  markAttendance,
  removeAttendee,
  getEventAddress,
  rateHost,
];
