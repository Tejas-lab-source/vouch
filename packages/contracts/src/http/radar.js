// @ts-check
import { z } from 'zod';
import { RadarBand, RadarLive, RadarState, RadarVisibility } from '../common/radar.js';
import { ProfileCard } from '../common/entities.js';
import {
  MatchId,
  PublicUserId,
  RadarAreaId,
  RadarZoneId,
  SwipeId,
  Timestamp,
} from '../common/ids.js';
import { page, PageQuery } from '../common/pagination.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 18 — Vouch Radar (ADRs 0064 to 0071). Position bodies carry a raw latitude and
 * longitude. The server snaps them to a grid cell before anything else and never stores, logs
 * or echoes them, so these two routes are `PUT` (no idempotency record of the body is kept).
 */

/** A raw position as the phone reports it. Used for the request only; see the module note. */
const Position = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000).describe('Reported accuracy, in metres.'),
});

export const RadarSession = z.strictObject({
  state: RadarState.describe(
    '`off` (no session), `visible`, or `hidden` (a session is on but you are not shown; no reason is given).',
  ),
  endsAt: Timestamp.nullable().describe('When the session ends by itself; null when off.'),
  visibility: RadarVisibility.nullable().describe('Your own choice; null until chosen.'),
});

/**
 * Phase 29 (ADR 0132): your Radar ON choice and whether you are on the map right now. Radar
 * stays on (also when the app is closed) until you turn it off or `enabledUntil` passes.
 */
export const RadarPresence = z.strictObject({
  on: z.boolean().describe('Whether Radar is switched on for you.'),
  live: RadarLive.nullable().describe(
    'Null when off. `waiting` until a position arrives (or after the phone went quiet).',
  ),
  enabledUntil: Timestamp.nullable().describe('When Radar switches itself off; null when off.'),
  visibility: RadarVisibility.nullable().describe('Your own choice; null until chosen.'),
});

export const getRadarPresence = defineEndpoint({
  id: 'getRadarPresence',
  module: 'radar',
  method: 'GET',
  path: '/v1/radar/presence',
  auth: 'user',
  summary: 'Phase 29: whether Radar is on for you and whether you are on the map now.',
  response: { status: 200, schema: RadarPresence },
  errors: ['FEATURE_DISABLED'],
});

export const enableRadarPresence = defineEndpoint({
  id: 'enableRadarPresence',
  module: 'radar',
  method: 'PUT',
  path: '/v1/radar/presence',
  auth: 'user',
  summary: 'Phase 29: turn Radar on (or renew it). Others can find you once a position arrives.',
  description:
    'Needs the Radar consent, an explicit visibility choice (`matches_only` or `all_students`) ' +
    'and a Radar that is not restricted for you. Radar then stays on, including while the app is ' +
    'closed, until you turn it off or `RADAR_ON_MAX_HOURS` passes. Calling it again renews it.',
  body: z.strictObject({}),
  response: { status: 200, schema: RadarPresence },
  errors: [
    'FEATURE_DISABLED',
    'CONSENT_REQUIRED',
    'FEATURE_RESTRICTED',
    'RADAR_VISIBILITY_REQUIRED',
    'FORBIDDEN',
  ],
});

export const disableRadarPresence = defineEndpoint({
  id: 'disableRadarPresence',
  module: 'radar',
  method: 'DELETE',
  path: '/v1/radar/presence',
  auth: 'user',
  summary: 'Phase 29: turn Radar off. You leave the map before this answers. Idempotent.',
  response: { status: 200, schema: RadarPresence },
  errors: ['FEATURE_DISABLED'],
});

export const getRadarSession = defineEndpoint({
  id: 'getRadarSession',
  module: 'radar',
  method: 'GET',
  path: '/v1/radar/session',
  auth: 'user',
  summary: 'Phase 18: whether your Radar session is on, and when it ends.',
  response: { status: 200, schema: RadarSession },
  errors: ['FEATURE_DISABLED'],
});

export const startRadarSession = defineEndpoint({
  id: 'startRadarSession',
  module: 'radar',
  method: 'POST',
  path: '/v1/radar/session',
  auth: 'user',
  summary: 'Phase 18: turn Radar on for a while. Nobody is shown until the first position arrives.',
  description:
    'Needs the Radar consent, an explicit visibility choice (`matches_only` or `all_students`, ' +
    'no default) and a Radar that is not restricted for you. The server clamps `minutes` to ' +
    '`RADAR_SESSION_MAX_MINUTES` (default 60 minutes when omitted). Idempotent per key.',
  body: z.strictObject({
    minutes: z.int().min(5).max(240).optional(),
  }),
  response: { status: 200, schema: RadarSession },
  errors: [
    'FEATURE_DISABLED',
    'CONSENT_REQUIRED',
    'FEATURE_RESTRICTED',
    'RADAR_VISIBILITY_REQUIRED',
    'FORBIDDEN',
  ],
});

export const stopRadarSession = defineEndpoint({
  id: 'stopRadarSession',
  module: 'radar',
  method: 'DELETE',
  path: '/v1/radar/session',
  auth: 'user',
  summary: 'Phase 18: turn Radar off and disappear at once. Idempotent.',
  response: { status: 200, schema: RadarSession },
  errors: ['FEATURE_DISABLED'],
});

export const sendRadarPosition = defineEndpoint({
  id: 'sendRadarPosition',
  module: 'radar',
  method: 'PUT',
  path: '/v1/radar/position',
  auth: 'user',
  summary: 'Send your current position while Radar is on (the phone sends about one a minute).',
  description:
    'The server keeps only the grid cell and drops the coordinates at once. A position sent too ' +
    'soon after the last one is ignored and the current state is returned (not an error). ' +
    '`hidden` is the only thing a client learns when it is not being shown. ' +
    '`RADAR_NOT_ACTIVE` means Radar is off for you (turned off, expired, restricted): stop sending.',
  body: Position,
  response: { status: 200, schema: RadarSession },
  errors: ['FEATURE_DISABLED', 'RADAR_NOT_ACTIVE', 'RADAR_ACCURACY_TOO_LOW', 'FEATURE_RESTRICTED'],
});

export const RadarSettings = z.strictObject({
  visibility: RadarVisibility.nullable().describe(
    'Null until you choose. Radar cannot start without `matches_only` or `all_students`.',
  ),
  consent: z.boolean().describe('Whether the current Radar consent text is accepted.'),
  consentVersion: z.string().describe('The Radar consent text version the server expects.'),
  privateZones: z.int().min(0),
  privateZonesMax: z.int().min(1),
  zonesNeedRefresh: z.boolean().describe('True when old private zones stopped matching.'),
  sessionMinutesDefault: z.int().min(5),
  sessionMinutesMax: z.int().min(5),
  onMaxHours: z.int().min(1).describe('Phase 29: Radar switches itself off after this many hours.'),
});

export const getRadarSettings = defineEndpoint({
  id: 'getRadarSettings',
  module: 'radar',
  method: 'GET',
  path: '/v1/me/radar-settings',
  auth: 'user',
  summary: 'Phase 18: your Radar choices.',
  response: { status: 200, schema: RadarSettings },
  errors: ['FEATURE_DISABLED'],
});

export const putRadarSettings = defineEndpoint({
  id: 'putRadarSettings',
  module: 'radar',
  method: 'PUT',
  path: '/v1/me/radar-settings',
  auth: 'user',
  summary: 'Phase 18: choose who can see you on Radar.',
  description:
    'Choosing `nobody` ends any session at once. Changing visibility never needs the consent, ' +
    'but a session cannot start without it.',
  body: z.strictObject({ visibility: RadarVisibility }),
  response: { status: 200, schema: RadarSettings },
  errors: ['FEATURE_DISABLED'],
});

export const PrivateZone = z.strictObject({
  zoneId: RadarZoneId,
  createdAt: Timestamp,
});

export const listPrivateZones = defineEndpoint({
  id: 'listPrivateZones',
  module: 'radar',
  method: 'GET',
  path: '/v1/me/radar/private-zones',
  auth: 'user',
  summary: 'Phase 18: the places you marked private (ids only; no place data is kept).',
  response: { status: 200, schema: z.strictObject({ items: z.array(PrivateZone).max(20) }) },
  errors: ['FEATURE_DISABLED'],
});

export const createPrivateZone = defineEndpoint({
  id: 'createPrivateZone',
  module: 'radar',
  method: 'PUT',
  path: '/v1/me/radar/private-zones/{zoneId}',
  auth: 'user',
  summary: 'Phase 18: mark the place you are at as private (you are never shown there).',
  description:
    'The id is chosen by the client, so a retry returns the same zone. The server keeps only ' +
    'keyed hashes of the surrounding grid cells, no coordinates, no cell ids and no label.',
  params: z.strictObject({ zoneId: RadarZoneId }),
  body: Position,
  response: { status: 200, schema: PrivateZone },
  errors: ['FEATURE_DISABLED', 'RADAR_ACCURACY_TOO_LOW', 'CONFLICT'],
});

export const deletePrivateZone = defineEndpoint({
  id: 'deletePrivateZone',
  module: 'radar',
  method: 'DELETE',
  path: '/v1/me/radar/private-zones/{zoneId}',
  auth: 'user',
  summary: 'Phase 18: forget a private place. Idempotent.',
  params: z.strictObject({ zoneId: RadarZoneId }),
  response: { status: 200, schema: z.strictObject({ removed: z.boolean() }) },
  errors: ['FEATURE_DISABLED'],
});

/**
 * One person on Radar. Nothing finer than a band is ever sent: no distance, cell, coordinate,
 * bearing or timestamp. `angle` is a random-looking whole number of degrees, stable for this
 * viewer, person and session, used only to place the dot on the ring; it says nothing about
 * where the person is. Cards come in a stable pseudo-random order that does not follow distance.
 */
export const RadarCard = z.strictObject({
  card: ProfileCard,
  band: RadarBand,
  angle: z.int().min(0).max(359),
  activity: z
    .enum(['now', 'recently'])
    .describe('`now` = a position in the last few minutes (Phase 29: 3 minutes).'),
  relation: z.enum(['none', 'matched']),
  matchId: MatchId.nullable().describe('Set for a matched person ("Matched · Open chat").'),
});

export const RadarNearby = z.strictObject({
  state: RadarState,
  cards: z.array(RadarCard).max(200),
});

export const getRadarNearby = defineEndpoint({
  id: 'getRadarNearby',
  module: 'radar',
  method: 'GET',
  path: '/v1/radar/nearby',
  auth: 'user',
  summary: 'Phase 18: the people around you, in all three bands at once.',
  description:
    'Eligibility is checked again on every call. The answer is computed from your last accepted ' +
    'position and stays the same until your next one, so polling gives no extra information. ' +
    'No totals are returned. When you are `off` or `hidden` the list is empty. Clients filter ' +
    'by band locally.',
  response: { status: 200, schema: RadarNearby },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED'],
});

// --- Phase 29: Start Searching and the campus map (ADRs 0134, 0135) ------------------------

export const RadarSearch = z.strictObject({
  state: RadarLive.describe(
    '`waiting`: Radar is on but no position has arrived yet; `hidden`: you are in a private ' +
      'place and see nobody either; `visible`: the list below.',
  ),
  cards: z.array(RadarCard).max(200),
});

export const searchRadar = defineEndpoint({
  id: 'searchRadar',
  module: 'radar',
  method: 'POST',
  path: '/v1/radar/search',
  auth: 'user',
  summary: 'Phase 29: Start Searching — the people around you now.',
  description:
    'An explicit action, separate from being visible: it needs Radar on and searches from your ' +
    'last accepted position (you cannot search while invisible). Eligibility, the crowd rule ' +
    'and the bands are the same as before; no totals and no places are returned. Searching ' +
    'from more distinct places than the hourly or daily limit returns the result from the last ' +
    'place allowed (no error). The answer is never stored for replay.',
  body: z.strictObject({}),
  response: { status: 200, schema: RadarSearch },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED', 'RADAR_NOT_ACTIVE'],
});

/** A campus area's geohash cells (6 or 7 characters): a public place named by staff. */
export const RadarAreaCell = z.string().regex(/^[0-9b-hjkmnp-z]{6,7}$/);

export const RadarMapArea = z.strictObject({
  id: RadarAreaId,
  name: z.string().min(1).max(80),
  cells: z.array(RadarAreaCell).min(1).max(200),
  activity: z
    .enum(['busy', 'very_busy'])
    .nullable()
    .describe('`busy` 5–14 people, `very_busy` 15+; null when quieter. Never a count.'),
});

export const RadarMap = z.strictObject({
  areas: z.array(RadarMapArea).max(200),
  refreshedAt: Timestamp.describe('When the levels were computed (they change every 5 minutes).'),
});

export const getRadarMap = defineEndpoint({
  id: 'getRadarMap',
  module: 'radar',
  method: 'GET',
  path: '/v1/radar/map',
  auth: 'user',
  summary: 'Phase 29: how busy the named areas of your campus are.',
  description:
    'The same answer for everyone on the campus for 5 minutes: each staff-named area with an ' +
    'activity level, or null when fewer than 5 people are there. No people, no counts, no ' +
    'positions.',
  response: { status: 200, schema: RadarMap },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'CONSENT_REQUIRED', 'FORBIDDEN'],
});

/** A campus area as staff manage it. */
export const RadarArea = z.strictObject({
  id: RadarAreaId,
  clusterId: z.uuid(),
  name: z.string().min(1).max(80),
  cells: z.array(RadarAreaCell).min(1).max(200),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});

export const waveAtRadarCard = defineEndpoint({
  id: 'waveAtRadarCard',
  module: 'radar',
  method: 'POST',
  path: '/v1/radar/waves',
  auth: 'user',
  summary: 'Phase 18: wave at someone you see on Radar.',
  description:
    'Always the same answer, whoever the target is and whatever happens: the wave counts only ' +
    'when the person is in your current nearby result, you are within your wave limits and ' +
    'nothing else forbids it; anything else is dropped silently. A wave is never announced to ' +
    'the other person. When both of you wave, it becomes a normal match (chat) and you are ' +
    'told by the match, not by this answer.',
  idempotency: 'body',
  idempotencyField: 'targetId',
  body: z.strictObject({ targetId: PublicUserId }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED'],
});

/**
 * Phase 29 (ADR 0136): Like or Pass someone from your latest Radar search, or answer someone who
 * liked you on Radar.
 */
export const swipeRadar = defineEndpoint({
  id: 'swipeRadar',
  module: 'radar',
  method: 'POST',
  path: '/v1/radar/swipes',
  auth: 'user',
  summary: 'Phase 29: Like or Pass someone from Radar.',
  description:
    'Counts only when the person was in your latest Radar search, or liked you on Radar and you ' +
    'have not answered yet; anything else is dropped silently with the same answer. A mutual ' +
    'like creates exactly one match (`matched` true with its id). Idempotent on `swipeId`. A ' +
    'Radar pass is kept 180 days, so the person does not come back in your searches.',
  idempotency: 'body',
  idempotencyField: 'swipeId',
  body: z.strictObject({
    swipeId: SwipeId,
    targetId: PublicUserId,
    direction: z.enum(['like', 'pass']),
  }),
  response: {
    status: 200,
    schema: z.strictObject({ matched: z.boolean(), matchId: MatchId.nullable() }),
  },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'RATE_LIMITED', 'PROFILE_INCOMPLETE'],
});

/** One person who liked you on Radar. No time, place or distance (ADR 0136). */
export const RadarLike = z.strictObject({ card: ProfileCard });

export const listRadarLikes = defineEndpoint({
  id: 'listRadarLikes',
  module: 'radar',
  method: 'GET',
  path: '/v1/me/radar/likes',
  auth: 'user',
  summary: 'Phase 29: people who liked you on Radar and you have not answered.',
  description:
    'Newest first. Only people still eligible for you (blocks both ways, bans, Radar ' +
    'restrictions, profile visibility, preferences) are listed, so a page can hold fewer than ' +
    '`limit` items while `nextCursor` is not null. No time, place or distance is shown. Answer ' +
    'with `POST /v1/radar/swipes`.',
  query: PageQuery,
  response: { status: 200, schema: page(RadarLike) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED'],
});

export const radarEndpoints = [
  swipeRadar,
  listRadarLikes,
  searchRadar,
  getRadarMap,
  getRadarPresence,
  enableRadarPresence,
  disableRadarPresence,
  waveAtRadarCard,
  getRadarNearby,
  getRadarSession,
  startRadarSession,
  stopRadarSession,
  sendRadarPosition,
  getRadarSettings,
  putRadarSettings,
  listPrivateZones,
  createPrivateZone,
  deletePrivateZone,
];
