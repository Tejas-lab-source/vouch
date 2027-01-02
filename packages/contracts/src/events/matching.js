// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

export const matchCreated = defineEvent({
  name: 'match.created.v1',
  producer: 'matching',
  description: 'A mutual like created a match (exactly once per pair).',
  payload: z.strictObject({
    matchId: Uuidv7,
    userLow: Uuidv7,
    userHigh: Uuidv7,
    firstLikerId: Uuidv7.describe('Notifications pushes to this user.'),
    createdAt: Timestamp,
    source: z
      .enum(['deck', 'radar', 'search', 'free_now'])
      .optional()
      .describe(
        'Phase 18 and 21: what the second like came from. Absent means `deck`. Phase 34: ' +
          '`free_now` for a wave back (the first waver is `firstLikerId`).',
      ),
  }),
});

export const matchUnmatched = defineEvent({
  name: 'match.unmatched.v1',
  producer: 'matching',
  description: 'A match ended permanently. Chat closes the conversation.',
  payload: z.strictObject({
    matchId: Uuidv7,
    userLow: Uuidv7,
    userHigh: Uuidv7,
    unmatchedBy: Uuidv7.nullable().describe('Null when ended by a block, ban or deletion.'),
    unmatchedAt: Timestamp,
  }),
});

export const swipeRecorded = defineEvent({
  name: 'swipe.recorded.v1',
  producer: 'matching',
  description:
    'Phase 16 (ADR 0054): a like or a pass was recorded, written in the swipe transaction. ' +
    'Passes sit in a buffer and may be written later, so a pass is only announced once it is ' +
    'recorded. Never carries anything but who, whom and which way.',
  payload: z.strictObject({
    swiperId: Uuidv7,
    targetId: Uuidv7,
    direction: z.enum(['like', 'pass']),
    swipedAt: Timestamp,
    source: z
      .enum(['deck', 'radar', 'search'])
      .optional()
      .describe(
        'Phase 18 and 21: `radar` for a wave, `search` for a like from Search. Absent means ' +
          '`deck`. Recommendations ignore both.',
      ),
  }),
});

export const radarLikeReceived = defineEvent({
  name: 'radar.like_received.v1',
  producer: 'matching',
  description:
    'Phase 29 (ADR 0136): someone liked the target on Radar (Like from a search, not a wave), ' +
    'the like was stored for the first time and made no match. Written in the like ' +
    'transaction. Notifications sends one generic push per liker and target. Never carries a ' +
    'place, a distance or a time beyond when it was recorded.',
  payload: z.strictObject({ likerId: Uuidv7, targetId: Uuidv7, likedAt: Timestamp }),
});

export const freeNowWaveReceived = defineEvent({
  name: 'freenow.wave_received.v1',
  producer: 'matching',
  description:
    "Phase 34: someone waved at the target in Free now, for the first time in the sender's hour. " +
    'Written in the wave transaction. Notifications sends one generic push ("Someone waved at ' +
    'you on Vouch"). Never carries the activity, a place or a time beyond when it was sent.',
  payload: z.strictObject({ senderId: Uuidv7, targetId: Uuidv7, wavedAt: Timestamp }),
});

export const matchingEvents = [
  matchCreated,
  matchUnmatched,
  swipeRecorded,
  radarLikeReceived,
  freeNowWaveReceived,
];
