// @ts-check
import { z } from 'zod';
import { ProfileCard } from '../common/entities.js';
import { MatchId, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEndpoint } from './endpoint.js';

/**
 * Phase 34 — Free now (flag `free_now.v1`, off by default). "I'm free for an hour" for students
 * on the same campus, a wave, and a wave back that makes an ordinary match. There is NO location
 * anywhere: no position, place, distance or "on campus" claim in any request or response. Every
 * route answers FEATURE_DISABLED while the flag is off. A person with an open Radar restriction
 * (Free now replaces Radar; ADR 0147) gets FEATURE_RESTRICTED and is never listed.
 */

export const FreeNowActivity = z
  .enum(['chai', 'food', 'walk', 'study'])
  .describe('What the person is free for.');

export const FreeNowAudience = z
  .enum(['everyone', 'women', 'matches'])
  .describe(
    'Who can see you and wave at you. `women`: only women see you, and you see only women. ' +
      '`matches`: only people you have matched with, both ways.',
  );

export const FreeNowMe = z.strictObject({
  activity: FreeNowActivity,
  audience: FreeNowAudience,
  endsAt: Timestamp.describe('When it turns off by itself (one hour after it started).'),
});

export const FreeNowPerson = z.strictObject({
  card: ProfileCard,
  activity: FreeNowActivity,
  until: Timestamp.describe('When their hour ends.'),
  waved: z.boolean().describe('Whether you already waved at them in this hour.'),
});

export const FreeNowWave = z.strictObject({
  waveId: Uuidv7.describe('Use it to wave back or to say not now.'),
  card: ProfileCard,
  activity: FreeNowActivity,
  until: Timestamp.describe('When their hour ends (the wave ends with it).'),
});

export const FreeNowView = z.strictObject({
  state: z
    .enum(['not_free', 'quiet', 'list'])
    .describe(
      '`not_free`: you are not free, so nobody is listed. `quiet`: fewer than 3 people are free ' +
        'for you right now, so nobody is listed and no number is given. `list`: the people.',
    ),
  me: FreeNowMe.nullable(),
  people: z.array(FreeNowPerson).max(50),
  waves: z
    .array(FreeNowWave)
    .max(50)
    .describe('People who waved at you and are still free (not the ones you said not now to).'),
});

export const getFreeNow = defineEndpoint({
  id: 'getFreeNow',
  module: 'matching',
  method: 'GET',
  path: '/v1/free-now',
  auth: 'user',
  summary: 'Phase 34: your hour, the people free now on your campus, and waves to you.',
  description:
    'Checked when read: an hour that has ended is simply gone (no job runs). Eligibility is the ' +
    'Discover read check in both directions, plus the audience rules. You must be free yourself ' +
    'to see anyone. Shown people are remembered for this hour; only they can be waved at.',
  response: { status: 200, schema: FreeNowView },
  errors: [
    'FEATURE_DISABLED',
    'FEATURE_RESTRICTED',
    'FORBIDDEN',
    'CAMPUS_REQUIRED',
    'RATE_LIMITED',
  ],
});

export const startFreeNow = defineEndpoint({
  id: 'startFreeNow',
  module: 'matching',
  method: 'PUT',
  path: '/v1/free-now/session',
  auth: 'user',
  summary: "Phase 34: I'm free for one hour (chai, food, walk or study).",
  description:
    'One hour, always. While an hour is running, calling it again returns that hour unchanged.',
  body: z.strictObject({ activity: FreeNowActivity, audience: FreeNowAudience }),
  response: { status: 200, schema: FreeNowMe },
  errors: [
    'FEATURE_DISABLED',
    'FEATURE_RESTRICTED',
    'FORBIDDEN',
    'CAMPUS_REQUIRED',
    'PROFILE_INCOMPLETE',
  ],
});

export const endFreeNow = defineEndpoint({
  id: 'endFreeNow',
  module: 'matching',
  method: 'DELETE',
  path: '/v1/free-now/session',
  auth: 'user',
  summary: "Phase 34: I'm done. Ends your hour at once; your waves end with it.",
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FORBIDDEN'],
});

export const waveFreeNow = defineEndpoint({
  id: 'waveFreeNow',
  module: 'matching',
  method: 'POST',
  path: '/v1/free-now/waves',
  auth: 'user',
  summary: 'Phase 34: wave at someone from your latest list.',
  description:
    'Always answers `{ ok: true }` and does the same work, whoever the target is. It counts ' +
    'only for someone your latest list showed, once per person per hour, within the limits. ' +
    'If they wave back, a chat opens; if not, nobody is told.',
  body: z.strictObject({ targetId: PublicUserId }),
  idempotency: 'header',
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'FORBIDDEN', 'RATE_LIMITED'],
});

export const waveBackFreeNow = defineEndpoint({
  id: 'waveBackFreeNow',
  module: 'matching',
  method: 'POST',
  path: '/v1/free-now/waves/{id}/back',
  auth: 'user',
  summary: 'Phase 34: wave back. Makes a normal match (or opens the existing chat).',
  params: z.strictObject({ id: Uuidv7 }),
  response: {
    status: 200,
    schema: z.strictObject({
      matchId: MatchId.describe('The match (and conversation) to open.'),
    }),
  },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'FORBIDDEN', 'NOT_FOUND'],
});

export const dismissFreeNowWave = defineEndpoint({
  id: 'dismissFreeNowWave',
  module: 'matching',
  method: 'POST',
  path: '/v1/free-now/waves/{id}/dismiss',
  auth: 'user',
  summary: 'Phase 34: not now. Hides the wave for this hour; the sender is never told.',
  params: z.strictObject({ id: Uuidv7 }),
  response: { status: 200, schema: z.strictObject({ ok: z.literal(true) }) },
  errors: ['FEATURE_DISABLED', 'FEATURE_RESTRICTED', 'FORBIDDEN'],
});

export const getFreeNowIntro = defineEndpoint({
  id: 'getFreeNowIntro',
  module: 'matching',
  method: 'GET',
  path: '/v1/free-now/intro/{id}',
  auth: 'user',
  summary: 'Phase 34: whether this match began with two waves, and for what ("You both waved").',
  params: z.strictObject({ id: MatchId }),
  response: {
    status: 200,
    schema: z.strictObject({ activity: FreeNowActivity.nullable() }),
  },
  errors: ['FEATURE_DISABLED'],
});

export const freeNowEndpoints = [
  getFreeNow,
  startFreeNow,
  endFreeNow,
  waveFreeNow,
  waveBackFreeNow,
  dismissFreeNowWave,
  getFreeNowIntro,
];
