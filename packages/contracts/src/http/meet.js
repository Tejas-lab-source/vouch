// @ts-check
import { z } from 'zod';
import { ConversationId, Timestamp, Uuidv7 } from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 34 — Meet here (flag `meet_here.v1`, off by default). Two matched people on the same
 * campus pick a busy, public place from a short list set by staff, and a time. A plan lives in
 * the chat (a `meet` message plus the plan's state), so the report flow and chat retention cover
 * it. There is NO location anywhere: each person only says "on my way" or "here" themselves.
 */

export const MeetIcon = z
  .enum(['cafe', 'food', 'library', 'gate', 'garden', 'sports', 'building', 'pin'])
  .describe('The icon shown on the pin and in the list.');

export const MeetPlace = z.strictObject({
  id: Uuidv7,
  name: z.string().min(1).max(60),
  note: z.string().max(120).describe('A short note, e.g. "Open 8 am to 8 pm".'),
  spot: z.string().max(120).describe('The exact meeting spot, e.g. "near the front door".'),
  icon: MeetIcon,
  x: z.number().min(0).max(100).describe('Pin position on the campus map, percent from the left.'),
  y: z.number().min(0).max(100).describe('Pin position on the campus map, percent from the top.'),
});

export const MeetStatus = z.enum(['not_left', 'on_the_way', 'here']);

export const MeetPlan = z.strictObject({
  id: Uuidv7,
  place: MeetPlace,
  meetAt: Timestamp,
  state: z
    .enum(['asked', 'accepted', 'declined', 'cancelled', 'expired'])
    .describe('Checked when read: a plan closes 2 hours after the meeting time.'),
  askedByMe: z.boolean(),
  myStatus: MeetStatus,
  theirStatus: MeetStatus,
});

export const MeetView = z.strictObject({
  available: z
    .boolean()
    .describe('Whether "Pick a place to meet" is shown: same campus and at least 2 places.'),
  places: z.array(MeetPlace).max(50),
  mapUrl: z
    .string()
    .max(200)
    .nullable()
    .describe('A path to the campus map image in the web app, or null to show only the list.'),
  plan: MeetPlan.nullable().describe('The open plan, or the latest one so its end shows.'),
});

const ChatParams = z.strictObject({ id: ConversationId });
const PlanParams = z.strictObject({ id: ConversationId, planId: Uuidv7 });
const MEET_ERRORS = /** @type {const} */ ([
  'FEATURE_DISABLED',
  'NOT_FOUND',
  'NOT_A_MEMBER',
  'CONVERSATION_CLOSED',
  'FORBIDDEN',
]);

export const getMeet = defineEndpoint({
  id: 'getMeet',
  module: 'chat',
  method: 'GET',
  path: '/v1/conversations/{id}/meet',
  auth: 'user',
  summary: 'Phase 34: the places you can pick and the open plan in this chat.',
  params: ChatParams,
  response: { status: 200, schema: MeetView },
  errors: [...MEET_ERRORS],
});

export const askMeet = defineEndpoint({
  id: 'askMeet',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/meet',
  auth: 'user',
  summary: 'Phase 34: ask to meet at a place, now or in 10 or 20 minutes.',
  description:
    'One open plan per chat: asking again ("Other place") replaces the open plan with the new ' +
    'request. The other person gets a card in the chat.',
  params: ChatParams,
  body: z.strictObject({
    placeId: Uuidv7,
    inMinutes: z.union([z.literal(0), z.literal(10), z.literal(20)]),
  }),
  response: { status: 200, schema: MeetPlan },
  errors: [...MEET_ERRORS, 'CONFLICT', 'RATE_LIMITED'],
});

export const answerMeet = defineEndpoint({
  id: 'answerMeet',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/meet/{planId}/answer',
  auth: 'user',
  summary: 'Phase 34: "OK, see you there" or "Not today" (only the person who was asked).',
  params: PlanParams,
  body: z.strictObject({ answer: z.enum(['ok', 'not_today']) }),
  idempotency: 'path',
  idempotencyField: 'planId',
  response: { status: 200, schema: MeetPlan },
  errors: [...MEET_ERRORS, 'CONFLICT'],
});

export const setMeetStatus = defineEndpoint({
  id: 'setMeetStatus',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/meet/{planId}/status',
  auth: 'user',
  summary: 'Phase 34: "I\'m on my way" or "I\'m here". Each person sets only their own.',
  params: PlanParams,
  body: z.strictObject({ status: z.enum(['on_the_way', 'here']) }),
  idempotency: 'path',
  idempotencyField: 'planId',
  response: { status: 200, schema: MeetPlan },
  errors: [...MEET_ERRORS, 'CONFLICT'],
});

export const cancelMeet = defineEndpoint({
  id: 'cancelMeet',
  module: 'chat',
  method: 'POST',
  path: '/v1/conversations/{id}/meet/{planId}/cancel',
  auth: 'user',
  summary: 'Phase 34: "Can\'t make it". Closes the plan for both.',
  params: PlanParams,
  idempotency: 'path',
  idempotencyField: 'planId',
  response: { status: 200, schema: MeetPlan },
  errors: [...MEET_ERRORS],
});

/** Staff: one place as Admin shows it. */
export const AdminMeetPlace = z.strictObject({
  ...MeetPlace.shape,
  campusId: Uuidv7,
  campusName: z.string().max(200).nullable(),
  position: z.int().min(0).max(999),
  active: z.boolean(),
  updatedAt: Timestamp,
});

const AdminMeetPlaceInput = z.strictObject({
  campusId: Uuidv7,
  name: z.string().trim().min(1).max(60),
  note: z.string().trim().max(120).default(''),
  spot: z.string().trim().max(120).default(''),
  icon: MeetIcon.default('pin'),
  x: z.coerce.number().min(0).max(100),
  y: z.coerce.number().min(0).max(100),
  position: z.coerce.number().int().min(0).max(999).default(0),
  active: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .default(true),
});

export const listAdminMeetPlaces = defineEndpoint({
  id: 'adminListMeetPlaces',
  module: 'admin',
  method: 'GET',
  path: '/v1/admin/meet-places',
  auth: 'admin',
  summary: 'Phase 34: meeting places by campus, in list order.',
  query: z.strictObject({ ...PageQuery.shape, campusId: Uuidv7.optional() }),
  response: { status: 200, schema: page(AdminMeetPlace) },
});

export const createAdminMeetPlace = defineEndpoint({
  id: 'adminCreateMeetPlace',
  module: 'admin',
  method: 'POST',
  path: '/v1/admin/meet-places',
  auth: 'admin',
  summary: 'Phase 34: add a busy, public meeting place to a campus. Audited.',
  body: AdminMeetPlaceInput,
  response: { status: 200, schema: AdminMeetPlace },
  errors: ['NOT_FOUND', 'VALIDATION_FAILED'],
});

export const updateAdminMeetPlace = defineEndpoint({
  id: 'adminUpdateMeetPlace',
  module: 'admin',
  method: 'PUT',
  path: '/v1/admin/meet-places/{id}',
  auth: 'admin',
  summary: 'Phase 34: edit, reorder or turn off a meeting place. Audited.',
  params: z.strictObject({ id: Uuidv7 }),
  body: AdminMeetPlaceInput,
  idempotency: 'path',
  idempotencyField: 'id',
  response: { status: 200, schema: AdminMeetPlace },
  errors: ['NOT_FOUND', 'VALIDATION_FAILED', 'CONFLICT'],
});

export const meetEndpoints = [getMeet, askMeet, answerMeet, setMeetStatus, cancelMeet];
export const adminMeetEndpoints = [listAdminMeetPlaces, createAdminMeetPlace, updateAdminMeetPlace];
