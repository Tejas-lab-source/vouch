// @ts-check
import * as s from './samples.js';

/** @param {string} name @param {unknown} payload */
const envelope = (name, payload) => ({
  id: 42,
  name,
  version: 1,
  occurredAt: s.TS,
  traceId: 'trace-1',
  payload,
});

const params = { valid: [{ eventId: s.ID }], invalid: [{ eventId: 'x' }, {}] };
const idParams = { valid: [{ id: s.ID }], invalid: [{ id: 'x' }, {}] };
const ok = { valid: [{ ok: true }], invalid: [{ ok: false }, {}] };
/** @param {unknown} item @param {unknown} bad */
const pageOf = (item, bad) => ({
  valid: [
    { items: [item], nextCursor: null },
    { items: [], nextCursor: s.CURSOR },
  ],
  invalid: [{ items: [bad], nextCursor: null }, { items: [] }],
});
const pageQuery = {
  valid: [{}, { cursor: s.CURSOR, limit: 10 }],
  invalid: [{ limit: 0 }, { x: 1 }],
};

const COST = { kind: 'at_venue', amountInr: 200 };
export const CARD = {
  eventId: s.ID,
  title: 'Chai at the corner',
  category: 'chai_meetup',
  emoji: '☕',
  tier: 'low',
  startsAt: s.TS,
  endsAt: s.TS,
  area: 'Koramangala',
  city: 'Bengaluru',
  cost: COST,
  womenOnly: false,
  alcohol: false,
  minAge: null,
  badge: 'student_host',
  goingCount: 3,
  capacity: 10,
  full: false,
  coverUrl: null,
  cover: null,
  audience: 'all',
  mine: false,
  join: null,
  clubEvent: false,
};
export const DETAIL = {
  ...CARD,
  description: 'Casual chai.',
  rules: 'Be kind.',
  venueType: 'public',
  address: 'Chai Point, 5th Block',
  addressAvailableAt: null,
  audience: 'my_college',
  autoApprove: false,
  host: {
    userId: s.PUBLIC_ID,
    name: 'Aditi',
    badge: 'student_host',
    ratingAverage: 4.5,
    eventsHosted: 4,
  },
  paymentNotice: "Payments are between you and the host. Vouch doesn't process or refund payments.",
  safetyTips: false,
  emergency: [{ label: 'Police', number: '112' }],
  canRate: false,
  rated: false,
  reviewNote: null,
};
const badDetail = { ...DETAIL, venueType: 'rooftop' };
const detailOf = { valid: [DETAIL], invalid: [badDetail, { ...DETAIL, extra: 1 }] };
const detailV2Of = {
  valid: [DETAIL, { ...DETAIL, clubId: s.ID, host: null }],
  invalid: [badDetail, { ...DETAIL, extra: 1 }],
};
export const EVENT_INPUT = {
  title: 'Chai at the corner',
  category: 'chai_meetup',
  description: 'Casual chai.',
  rules: 'Be kind.',
  startsAt: '2026-12-20T10:00:00Z',
  endsAt: '2026-12-20T12:00:00Z',
  venueType: 'public',
  localityId: s.ID2,
  address: 'Chai Point, 5th Block',
  capacity: 10,
  cost: COST,
  alcohol: false,
  minAge: null,
  womenOnly: false,
  audience: 'my_college',
  autoApprove: false,
  coverUploadId: null,
};
const eventInputBad = [
  { ...EVENT_INPUT, endsAt: '2026-12-20T09:00:00Z' },
  { ...EVENT_INPUT, alcohol: true },
  { ...EVENT_INPUT, cost: { kind: 'free', amountInr: 100 } },
  { ...EVENT_INPUT, capacity: 1 },
];
const HOST_APP = {
  applicationId: s.ID,
  hostType: 'student_host',
  status: 'pending',
  decisionReason: null,
  createdAt: s.TS,
  decidedAt: null,
};
const ADMIN_APP = {
  applicationId: s.ID,
  userId: s.PUBLIC_ID,
  hostType: 'verified_organiser',
  status: 'pending',
  bio: 'We run trips.',
  categories: ['day_trip'],
  agreementVersion: '2026-12-draft',
  organisation: {
    name: 'Trek Co',
    contact: 'ops@example.com',
    registration: null,
    hasDocument: true,
  },
  eligibility: { verified: true, face: true, phone: true, accountAgeDays: 90, goodStanding: true },
  createdAt: s.TS,
  decidedAt: null,
  decisionReason: null,
};
const ADMIN_APPROVAL = {
  eventId: s.ID,
  title: 'House party',
  description: 'Music.',
  rules: 'Be kind.',
  category: 'house_party',
  tier: 'private_venue',
  status: 'pending_approval',
  startsAt: s.TS,
  endsAt: s.TS,
  area: 'Indiranagar',
  city: 'Bengaluru',
  venueType: 'private',
  capacity: 20,
  alcohol: false,
  womenOnly: false,
  costKind: 'free',
  host: {
    userId: s.PUBLIC_ID,
    hostType: 'student_host',
    eventsHosted: 0,
    ratingAverage: null,
    ratingCount: 0,
    upheldReports: 0,
    onProbation: true,
  },
  createdAt: s.TS,
  reviewNote: null,
};
const FLAG = {
  flagId: s.ID,
  eventId: s.ID2,
  hostId: s.PUBLIC_ID,
  kind: 'felt_unsafe',
  stars: 1,
  note: null,
  status: 'open',
  createdAt: s.TS,
};
const CATEGORY = {
  key: 'chai_meetup',
  label: 'Chai meetup',
  labelHi: null,
  emoji: '☕',
  tier: 'low',
  enabled: true,
  sortOrder: 1,
};
const LOCALITY = { id: s.ID, city: 'Bengaluru', name: 'Koramangala', enabled: true };

/** Phase 23 fixtures: HTTP and events. @type {Record<string, { valid: unknown[], invalid: unknown[] }>} */
export const eventsFixtures = {
  'getEventsConfig.response': {
    valid: [
      {
        enabled: true,
        privateVenues: false,
        trips: false,
        categories: [
          { key: 'chai_meetup', label: 'Chai meetup', emoji: '☕', tier: 'low', available: true },
        ],
        localities: [{ id: s.ID, city: 'Bengaluru', name: 'Koramangala' }],
        defaultCity: 'Bengaluru',
        emergency: [{ label: 'Police', number: '112' }],
        paymentNotice: 'x',
        hideFromFeed: false,
        limits: {
          titleMax: 80,
          descriptionMax: 1500,
          rulesMax: 600,
          capacityMax: 500,
          ratingDays: 7,
          addressRevealHours: 3,
        },
      },
    ],
    invalid: [{ enabled: true }],
  },
  'getEventHost.response': {
    valid: [
      {
        enabled: true,
        isHost: false,
        hostType: null,
        paused: false,
        categories: [],
        eventsHosted: 0,
        onProbation: true,
        application: HOST_APP,
        eligibility: { eligible: false, missing: ['phone', 'account_age'] },
        agreementVersion: '2026-12-draft',
      },
    ],
    invalid: [{ enabled: true, isHost: false }],
  },
  'applyAsHost.body': {
    valid: [
      {
        hostType: 'student_host',
        bio: 'I like chai.',
        categories: ['chai_meetup'],
        agreementVersion: '2026-12-draft',
        accepted: true,
      },
      {
        hostType: 'verified_organiser',
        bio: 'Trips.',
        categories: ['day_trip'],
        agreementVersion: '2026-12-draft',
        accepted: true,
        organisation: { name: 'Trek Co', contact: 'ops@example.com' },
      },
    ],
    invalid: [
      {
        hostType: 'verified_organiser',
        bio: 'Trips.',
        categories: ['day_trip'],
        agreementVersion: 'v',
        accepted: true,
      },
      {
        hostType: 'student_host',
        bio: 'x',
        categories: ['chai_meetup'],
        agreementVersion: 'v',
        accepted: false,
      },
      {
        hostType: 'student_host',
        bio: 'x',
        categories: [],
        agreementVersion: 'v',
        accepted: true,
      },
    ],
  },
  'applyAsHost.response': { valid: [HOST_APP], invalid: [{ ...HOST_APP, status: 'maybe' }] },
  'createEventUpload.body': {
    valid: [
      { purpose: 'event_cover', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      { purpose: 'event_organiser_doc', file: { contentType: 'image/png', sizeBytes: 1000 } },
    ],
    invalid: [
      { purpose: 'club_proof', file: { contentType: 'image/jpeg', sizeBytes: 1000 } },
      { purpose: 'event_cover', file: { contentType: 'image/gif', sizeBytes: 1000 } },
    ],
  },
  'createEventUpload.response': {
    valid: [
      {
        uploadId: s.ID,
        url: 'https://storage.example/u',
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
        expiresAt: '2026-12-10T10:00:00.000Z',
      },
    ],
    invalid: [
      {
        uploadId: s.ID,
        url: 'https://storage.example/u',
        method: 'POST',
        headers: {},
        expiresAt: '2026-12-10T10:00:00.000Z',
      },
    ],
  },
  'getEventSettings.response': {
    valid: [{ hideFromFeed: false, trustedContact: null }],
    invalid: [{ hideFromFeed: 'no', trustedContact: null }],
  },
  'putEventSettings.body': {
    valid: [{ hideFromFeed: true, trustedContact: { name: 'Mum', contact: '+910000000000' } }],
    invalid: [{ hideFromFeed: true }],
  },
  'putEventSettings.response': {
    valid: [{ hideFromFeed: false, trustedContact: null }],
    invalid: [{}],
  },
  'listEvents.query': {
    valid: [
      {},
      { section: 'today', category: 'chai_meetup', cost: 'free', womenOnly: 'true' },
      { myCampusOnly: 'true' },
    ],
    invalid: [{ section: 'never' }, { cost: 'cheap' }, { myCampusOnly: 'maybe' }],
  },
  'listEvents.response': pageOf(CARD, { ...CARD, tier: 'x' }),
  'listMyEvents.query': {
    valid: [{ role: 'hosting' }, { role: 'past', limit: 5 }],
    invalid: [{}, { role: 'all' }],
  },
  'listMyEvents.response': pageOf(CARD, { ...CARD, join: 'maybe' }),
  'getEvent.params': params,
  'getEvent.response': { ...detailOf, invalid: [...detailOf.invalid, { ...DETAIL, host: null }] },
  'createEvent.body': {
    valid: [{ eventId: s.ID, event: EVENT_INPUT }],
    invalid: [...eventInputBad.map((event) => ({ eventId: s.ID, event })), { event: EVENT_INPUT }],
  },
  'createEvent.response': detailOf,
  'updateEvent.params': params,
  'updateEvent.body': {
    valid: [{ event: EVENT_INPUT }],
    invalid: [{ event: eventInputBad[0] }, {}],
  },
  'updateEvent.response': detailOf,
  // Phase 26: v1 always names a host; v2 allows null for a club event.
  'getEventV2.params': params,
  'getEventV2.response': detailV2Of,
  'updateEventV2.params': params,
  'updateEventV2.body': {
    valid: [{ event: EVENT_INPUT }],
    invalid: [{ event: eventInputBad[0] }, {}],
  },
  'updateEventV2.response': detailV2Of,
  'cancelEvent.params': params,
  'cancelEvent.response': ok,
  'requestEventJoin.params': params,
  'requestEventJoin.body': {
    valid: [{}, { acceptedSafetyTips: true, hideMe: false }],
    invalid: [{ hideMe: 'yes' }, { extra: 1 }],
  },
  'requestEventJoin.response': {
    valid: [{ join: 'requested' }, { join: 'waitlisted' }],
    invalid: [{ join: 'maybe' }, {}],
  },
  'cancelEventJoin.params': params,
  'cancelEventJoin.response': ok,
  'putEventAttendance.params': params,
  'putEventAttendance.body': { valid: [{ hideMe: true }], invalid: [{}, { hideMe: 'x' }] },
  'putEventAttendance.response': { valid: [{ hideMe: false }], invalid: [{}] },
  'listEventJoinRequests.params': params,
  'listEventJoinRequests.query': {
    valid: [{}, { status: 'waitlisted' }],
    invalid: [{ status: 'cancelled' }],
  },
  'listEventJoinRequests.response': pageOf(
    { userId: s.PUBLIC_ID, status: 'requested', requestedAt: s.TS, card: s.card, noShows: 0 },
    { userId: s.PUBLIC_ID, status: 'requested', requestedAt: s.TS, card: s.card },
  ),
  'decideEventJoinRequests.params': params,
  'decideEventJoinRequests.body': {
    valid: [{ userIds: [s.PUBLIC_ID], decision: 'approve' }],
    invalid: [
      { userIds: [], decision: 'approve' },
      { userIds: [s.PUBLIC_ID], decision: 'ban' },
    ],
  },
  'decideEventJoinRequests.response': {
    valid: [{ approved: 1, declined: 0, waitlisted: 0, skipped: 0 }],
    invalid: [{ approved: -1, declined: 0, waitlisted: 0, skipped: 0 }, {}],
  },
  'listEventAttendees.params': params,
  'listEventAttendees.response': {
    valid: [
      { goingCount: 2, attendees: [] },
      { goingCount: 1, attendees: [{ userId: s.PUBLIC_ID, card: s.card, attended: null }] },
    ],
    invalid: [{ goingCount: -1, attendees: [] }, { goingCount: 1 }],
  },
  'markEventAttendance.params': params,
  'markEventAttendance.body': {
    valid: [{ marks: [{ userId: s.PUBLIC_ID, attended: true }] }],
    invalid: [{ marks: [] }, { marks: [{ userId: s.PUBLIC_ID }] }],
  },
  'markEventAttendance.response': { valid: [{ marked: 1 }], invalid: [{ marked: -1 }] },
  'removeEventAttendee.params': {
    valid: [{ eventId: s.ID, userId: s.PUBLIC_ID }],
    invalid: [{ eventId: s.ID }, { eventId: 'x', userId: s.PUBLIC_ID }],
  },
  'removeEventAttendee.response': ok,
  'getEventAddress.params': params,
  'getEventAddress.response': {
    valid: [{ address: '12 Palm Road', availableUntil: s.TS }],
    invalid: [{ address: '12 Palm Road' }, { address: 'x'.repeat(301), availableUntil: s.TS }],
  },
  'rateEventHost.params': params,
  'rateEventHost.body': {
    valid: [
      { stars: 5, tags: ['well_organised'] },
      { stars: 1, tags: ['felt_unsafe'], note: 'x' },
    ],
    invalid: [{ stars: 6, tags: [] }, { stars: 3, tags: ['fun'] }, { tags: [] }],
  },
  'rateEventHost.response': ok,
  'adminListHostApplications.query': {
    valid: [{}, { status: 'needs_info' }],
    invalid: [{ status: 'all' }],
  },
  'adminListHostApplications.response': pageOf(ADMIN_APP, { ...ADMIN_APP, status: 'x' }),
  'adminDecideHostApplication.params': idParams,
  'adminDecideHostApplication.body': {
    valid: [{ decision: 'approve' }, { decision: 'decline', reason: 'No' }],
    invalid: [{ decision: 'decline' }, { decision: 'maybe' }],
  },
  'adminDecideHostApplication.response': { valid: [ADMIN_APP], invalid: [{}] },
  'adminGetHostApplicationDocument.params': idParams,
  'adminGetHostApplicationDocument.response': {
    valid: [{ document: null }, { document: { contentType: 'image/png', base64: 'iVBORw0KGgo=' } }],
    invalid: [{ document: { contentType: 'application/pdf', base64: 'x' } }, {}],
  },
  'adminListEventApprovals.query': {
    valid: [{}, { tier: 'trip' }],
    invalid: [{ tier: 'high' }],
  },
  'adminListEventApprovals.response': pageOf(ADMIN_APPROVAL, { ...ADMIN_APPROVAL, tier: 'x' }),
  'adminDecideEvent.params': idParams,
  'adminDecideEvent.body': {
    valid: [{ decision: 'approve' }, { decision: 'request_changes', reason: 'Add rules' }],
    invalid: [{ decision: 'reject' }, { decision: 'ban', reason: 'x' }],
  },
  'adminDecideEvent.response': { valid: [ADMIN_APPROVAL], invalid: [{}] },
  'adminCancelEvent.params': idParams,
  'adminCancelEvent.body': { valid: [{ reason: 'Scam' }], invalid: [{}, { reason: '' }] },
  'adminCancelEvent.response': ok,
  'adminListEventRatingFlags.query': {
    valid: [{}, { status: 'resolved' }],
    invalid: [{ status: 'x' }],
  },
  'adminListEventRatingFlags.response': pageOf(FLAG, { ...FLAG, kind: 'x' }),
  'adminResolveEventRatingFlag.params': idParams,
  'adminResolveEventRatingFlag.body': {
    valid: [{ note: 'Checked', pauseHost: true }],
    invalid: [{ note: 'Checked' }, { pauseHost: true }],
  },
  'adminResolveEventRatingFlag.response': { valid: [FLAG], invalid: [{}] },
  'adminListEventCategories.response': {
    valid: [{ items: [CATEGORY] }],
    invalid: [{ items: [{ ...CATEGORY, tier: 'x' }] }],
  },
  'adminPutEventCategory.params': {
    valid: [{ key: 'chai_meetup' }],
    invalid: [{ key: 'Chai' }, {}],
  },
  'adminPutEventCategory.body': {
    valid: [
      { label: 'Chai', labelHi: null, emoji: '☕', tier: 'low', enabled: true, sortOrder: 1 },
    ],
    invalid: [{ label: 'Chai' }, { ...CATEGORY, key: 'x' }],
  },
  'adminPutEventCategory.response': { valid: [CATEGORY], invalid: [{}] },
  'adminListEventLocalities.query': {
    valid: [{}, { city: 'Pune' }],
    invalid: [{ city: 'x'.repeat(81) }],
  },
  'adminListEventLocalities.response': pageOf(LOCALITY, { ...LOCALITY, enabled: 'y' }),
  'adminPutEventLocality.params': idParams,
  'adminPutEventLocality.body': {
    valid: [{ city: 'Pune', name: 'Baner', enabled: true }],
    invalid: [{ city: 'Pune' }, { id: s.ID, city: 'Pune', name: 'Baner', enabled: true }],
  },
  'adminPutEventLocality.response': { valid: [LOCALITY], invalid: [{}] },
  'adminListEventAddressAccess.params': idParams,
  'adminListEventAddressAccess.query': pageQuery,
  'adminListEventAddressAccess.response': pageOf(
    { accessId: s.ID, eventId: s.ID2, userId: s.PUBLIC_ID, role: 'attendee', at: s.TS },
    { accessId: s.ID, eventId: s.ID2, userId: s.PUBLIC_ID, role: 'guest', at: s.TS },
  ),
  'event.event.created.v1': {
    valid: [
      envelope('event.created.v1', {
        eventId: s.ID,
        hostId: s.ID2,
        tier: 'low',
        category: 'chai_meetup',
        startsAt: s.TS,
        createdAt: s.TS,
      }),
    ],
    invalid: [
      envelope('event.created.v1', {
        eventId: s.ID,
        hostId: s.ID2,
        tier: 'low',
        category: 'chai_meetup',
        startsAt: s.TS,
        createdAt: s.TS,
        address: '12 Palm Road',
      }),
    ],
  },
  'event.event.approved.v1': {
    valid: [
      envelope('event.approved.v1', {
        eventId: s.ID,
        hostId: s.ID2,
        tier: 'trip',
        by: 'admin',
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('event.approved.v1', {
        eventId: s.ID,
        hostId: s.ID2,
        tier: 'trip',
        by: 'bot',
        at: s.TS,
      }),
    ],
  },
  'event.event.cancelled.v1': {
    valid: [
      envelope('event.cancelled.v1', {
        eventId: s.ID,
        hostId: s.ID2,
        reason: 'restricted',
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('event.cancelled.v1', { eventId: s.ID, hostId: s.ID2, reason: 'weather', at: s.TS }),
    ],
  },
  'event.event.join_approved.v1': {
    valid: [
      envelope('event.join_approved.v1', { eventId: s.ID, userId: s.ID2, hostId: s.ID2, at: s.TS }),
    ],
    invalid: [envelope('event.join_approved.v1', { eventId: s.ID, at: s.TS })],
  },
  'event.host.approved.v1': {
    valid: [envelope('host.approved.v1', { userId: s.ID, hostType: 'student_host', at: s.TS })],
    invalid: [envelope('host.approved.v1', { userId: s.ID, hostType: 'king', at: s.TS })],
  },
};
