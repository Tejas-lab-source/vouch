// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

/**
 * Phase 15B (ADRs 0043–0044): club access and post outcomes. The user ids here are internal and
 * reach only notifications and identity, which tell that user (push and email); they are never
 * shown to anyone else.
 */
export const clubAccessDecided = defineEvent({
  name: 'club.access_decided.v1',
  producer: 'clubs',
  description:
    'Staff approved or rejected a club access request. Notifications pushes and identity emails ' +
    'the requester, with the reason.',
  payload: z.strictObject({
    requestId: Uuidv7,
    userId: Uuidv7,
    clubName: z.string().min(1).max(80),
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().max(500),
    decidedAt: Timestamp,
  }),
});

export const clubGrantExpiring = defineEvent({
  name: 'club.grant_expiring.v1',
  producer: 'clubs',
  description:
    'A poster’s club access ends in CLUB_GRANT_REMINDER_DAYS: the renewal reminder (once).',
  payload: z.strictObject({
    grantId: Uuidv7,
    userId: Uuidv7,
    clubName: z.string().min(1).max(80),
    expiresAt: Timestamp,
  }),
});

export const clubGrantEnded = defineEvent({
  name: 'club.grant_ended.v1',
  producer: 'clubs',
  description:
    'A poster’s club access ended (expiry, graduation, ban, deletion, staff revoke or renewal). ' +
    'For records; nobody is notified.',
  payload: z.strictObject({
    grantId: Uuidv7,
    userId: Uuidv7,
    clubId: Uuidv7,
    reason: z.enum(['expired', 'graduation', 'banned', 'deleted', 'revoked', 'renewed']),
    endedAt: Timestamp,
  }),
});

export const clubPostModerated = defineEvent({
  name: 'club.post_moderated.v1',
  producer: 'clubs',
  description:
    'A club post was held or removed by staff. Only its poster is told, with the reason ' +
    '(staff posts have no poster to tell).',
  payload: z.strictObject({
    postId: Uuidv7,
    clubId: Uuidv7,
    posterUserId: Uuidv7,
    clubName: z.string().min(1).max(80),
    outcome: z.enum(['held', 'removed', 'rejected']),
    reason: z.string().max(500),
    at: Timestamp,
  }),
});

export const clubHandoverDecided = defineEvent({
  name: 'club.handover_decided.v1',
  producer: 'clubs',
  description:
    'Phase 26: staff approved or rejected a club handover. Notifications pushes both members ' +
    '(the nominating admin and the nominated editor); nobody else.',
  payload: z.strictObject({
    handoverId: Uuidv7,
    fromUserId: Uuidv7,
    toUserId: Uuidv7,
    clubName: z.string().min(1).max(80),
    decision: z.enum(['approved', 'rejected']),
    decidedAt: Timestamp,
  }),
});

export const clubPostNotified = defineEvent({
  name: 'club.post_notified.v1',
  producer: 'clubs',
  description:
    'Phase 26: a club post was published; these followers turned the bell on for the club. ' +
    'Emitted in batches; notifications pushes each once per post.',
  payload: z.strictObject({
    postId: Uuidv7,
    clubName: z.string().min(1).max(80),
    userIds: z.array(Uuidv7).min(1).max(500),
  }),
});

export const clubsEvents = [
  clubAccessDecided,
  clubGrantExpiring,
  clubGrantEnded,
  clubPostModerated,
  clubHandoverDecided,
  clubPostNotified,
];
