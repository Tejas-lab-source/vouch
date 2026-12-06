// @ts-check
import { z } from 'zod';
import { RadarState, RadarVisibility } from '../common/radar.js';
import { RadarZoneId, Timestamp } from '../common/ids.js';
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
  summary: 'Phase 18: send your current position while Radar is on (at most one per 5 minutes).',
  description:
    'The server keeps only the grid cell and drops the coordinates at once. A position sent too ' +
    'soon after the last one is ignored and the current state is returned (not an error). ' +
    '`hidden` is the only thing a client learns when it is not being shown.',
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

export const radarEndpoints = [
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
