// @ts-check
import { z } from 'zod';
import { EventHostType, EventTier } from '../common/events.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

/**
 * Phase 23 (ADR 0103 to 0112). Payloads carry ids and facts, never an address, a document or a
 * contact detail.
 */
export const eventCreated = defineEvent({
  name: 'event.created.v1',
  producer: 'events',
  description: 'A host created an event (it may still wait for moderation or approval).',
  payload: z.strictObject({
    eventId: Uuidv7,
    hostId: Uuidv7,
    tier: EventTier,
    category: z.string().max(40),
    startsAt: Timestamp,
    createdAt: Timestamp,
  }),
});

export const eventApproved = defineEvent({
  name: 'event.approved.v1',
  producer: 'events',
  description: 'An event went live (auto, or an admin approved it).',
  payload: z.strictObject({
    eventId: Uuidv7,
    hostId: Uuidv7,
    tier: EventTier,
    by: z.enum(['auto', 'admin']),
    at: Timestamp,
  }),
});

export const eventCancelled = defineEvent({
  name: 'event.cancelled.v1',
  producer: 'events',
  description: 'An event was cancelled (host, restriction, account deletion or admin).',
  payload: z.strictObject({
    eventId: Uuidv7,
    hostId: Uuidv7,
    reason: z.enum(['host', 'restricted', 'account_deleted', 'admin']),
    at: Timestamp,
  }),
});

export const eventJoinApproved = defineEvent({
  name: 'event.join_approved.v1',
  producer: 'events',
  description: 'A host approved (or a waitlist promoted) a person for an event.',
  payload: z.strictObject({
    eventId: Uuidv7,
    userId: Uuidv7,
    hostId: Uuidv7,
    at: Timestamp,
  }),
});

export const hostApproved = defineEvent({
  name: 'host.approved.v1',
  producer: 'events',
  description: 'An admin approved a host application.',
  payload: z.strictObject({
    userId: Uuidv7,
    hostType: EventHostType,
    at: Timestamp,
  }),
});

export const eventsEvents = [
  eventCreated,
  eventApproved,
  eventCancelled,
  eventJoinApproved,
  hostApproved,
];
