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

export const discoveryEndpoints = [getDeck, postDiscoverySignals];
