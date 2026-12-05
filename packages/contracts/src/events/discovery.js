// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

export const deckServed = defineEvent({
  name: 'deck.served.v1',
  producer: 'discovery',
  description: 'Cards shown to a viewer (impression log for later learned ranking).',
  payload: z.strictObject({
    viewerId: Uuidv7,
    targetIds: z.array(Uuidv7).min(1).max(10),
    servedAt: Timestamp,
    deckBuildId: z
      .uuid()
      .optional()
      .describe('Phase 16 (ADR 0054): the deck build these cards came from.'),
    positions: z
      .array(z.int().min(0).max(9999))
      .max(10)
      .optional()
      .describe('Phase 16: deck position of each card, in the order of `targetIds`.'),
    slots: z
      .array(z.int().min(0).max(1))
      .max(10)
      .optional()
      .describe(
        'Phase 17 (ADR 0059): how each card was placed, in the order of `targetIds`: 0 ranked, ' +
          '1 exploration slot. Never sent to clients.',
      ),
  }),
});

/** What a client may report about a card it was served (ADR 0055). Impressions are server-side. */
export const SIGNAL_KINDS = Object.freeze(['profile_open', 'photos_viewed_3plus']);
/** Dwell buckets: 1 under 2 s, 2 from 2 to 10 s, 3 over 10 s. Raw time is never stored. */
export const DWELL_BUCKETS = Object.freeze([1, 2, 3]);

export const discoverySignals = defineEvent({
  name: 'discovery.signals.v1',
  producer: 'discovery',
  description:
    'Phase 16 (ADR 0055): one accepted batch of client signals, every one already checked ' +
    'against the cards served to the viewer. Buckets only: no raw dwell, text or device data.',
  payload: z.strictObject({
    viewerId: Uuidv7,
    signals: z
      .array(
        z.strictObject({
          targetId: Uuidv7,
          kind: z.enum(SIGNAL_KINDS),
          dwell: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
        }),
      )
      .min(1)
      .max(20),
    at: Timestamp.describe('When the server accepted the batch (never a client time).'),
  }),
});

export const discoveryEvents = [deckServed, discoverySignals];
