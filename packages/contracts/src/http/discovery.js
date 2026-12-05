// @ts-check
import { z } from 'zod';
import { DeckCard } from '../common/entities.js';
import { PublicUserId } from '../common/ids.js';
import { DWELL_BUCKETS, SIGNAL_KINDS } from '../events/discovery.js';
import { defineEndpoint } from './endpoint.js';

export const getDeck = defineEndpoint({
  id: 'getDeck',
  module: 'discovery',
  method: 'GET',
  path: '/v1/deck',
  auth: 'user',
  summary: 'Next cards from the user’s campus cluster (up to 10).',
  description:
    'Cards come from a precomputed deck. Blocked, matched and deleted users are dropped at ' +
    'read time. An empty list means no eligible candidates right now. Phase 17 (ADR 0059): ' +
    'each card may carry `why`, one or two reasons built only from what is on both cards; ' +
    'a student with no deck yet, or while Redis is down, gets a short list from the cold deck.',
  response: { status: 200, schema: z.strictObject({ cards: z.array(DeckCard).max(10) }) },
  errors: ['PROFILE_INCOMPLETE'],
});

export const postDiscoverySignals = defineEndpoint({
  id: 'postDiscoverySignals',
  module: 'discovery',
  method: 'POST',
  path: '/v1/discovery/signals',
  auth: 'user',
  summary: 'Report what the viewer did with cards they were served (Phase 16, ADR 0055).',
  description:
    'A batch of up to 20 signals, sent every few seconds and when the app goes to the ' +
    'background. Only cards this viewer was served can be reported: anything else is dropped ' +
    'and counted, never stored. A signal is sent once; a repeat within 24 hours is ignored. ' +
    'Buckets only: `dwell` is 1 (under 2 s), 2 (2 to 10 s) or 3 (over 10 s). Impressions, ' +
    'likes and passes are recorded by the server and are not sent here. When the ' +
    '`recs.tracking` flag is off nothing is written and `accepted` is 0 (the clients also ' +
    'stop sending, reading the flag from `GET /v1/config`).',
  body: z.strictObject({
    signals: z
      .array(
        z.strictObject({
          targetId: PublicUserId,
          kind: z.enum(SIGNAL_KINDS),
          dwell: z
            .int()
            .refine((n) => DWELL_BUCKETS.includes(n), 'dwell is 1, 2 or 3')
            .optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  response: { status: 200, schema: z.strictObject({ accepted: z.int().min(0).max(20) }) },
});

const Personalisation = z.strictObject({
  personalise: z.boolean().describe('Whether the deck is personalised from the student’s swipes.'),
});

export const getPersonalisation = defineEndpoint({
  id: 'getPersonalisation',
  module: 'discovery',
  method: 'GET',
  path: '/v1/me/personalisation',
  auth: 'user',
  summary: 'Whether the deck is personalised from the student’s own swipes (Phase 17, ADR 0060).',
  description:
    'On unless the student turned it off. Only the student’s own setting is returned; nothing ' +
    'learned about them is ever returned.',
  response: { status: 200, schema: Personalisation },
});

export const putPersonalisation = defineEndpoint({
  id: 'putPersonalisation',
  module: 'discovery',
  method: 'PUT',
  path: '/v1/me/personalisation',
  auth: 'user',
  summary: 'Turn "Personalise my deck" on or off (Phase 17, ADR 0060).',
  description:
    'Off means the deck is ranked from profiles only, and what the student does with cards ' +
    'stops being learned from. What was learned before is kept until it is reset.',
  body: Personalisation,
  response: { status: 200, schema: Personalisation },
});

export const resetRecommendations = defineEndpoint({
  id: 'resetRecommendations',
  module: 'discovery',
  method: 'POST',
  path: '/v1/me/recommendations/reset',
  auth: 'user',
  summary: 'Forget everything learned from the student’s swipes (Phase 17, ADR 0060).',
  description:
    'Deletes the student’s taste counters and summary (live and stored) and rebuilds the deck ' +
    'from profiles. Swipes, matches and the interaction log are not touched.',
  response: { status: 200, schema: z.strictObject({ reset: z.literal(true) }) },
});

export const discoveryEndpoints = [
  getDeck,
  postDiscoverySignals,
  getPersonalisation,
  putPersonalisation,
  resetRecommendations,
];
