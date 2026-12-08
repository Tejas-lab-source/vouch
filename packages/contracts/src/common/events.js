// @ts-check
import { z } from 'zod';

/**
 * Phase 23: Events (ADRs 0103 to 0112). Shared names and limits.
 */

/** The risk tier of a category (ADR 0104). */
export const EventTier = z.enum(['low', 'private_venue', 'trip']);
export const EventHostType = z.enum(['student_host', 'verified_organiser']);
export const EventVenueType = z.enum(['public', 'private']);
export const EventCostKind = z.enum(['free', 'at_venue', 'upfront']);
export const EventAudience = z.enum(['my_college', 'all']);

/** What the host sees of an event's life; attendees only ever see live, ended or cancelled. */
export const EventStatus = z.enum([
  'pending_moderation',
  'pending_approval',
  'changes_requested',
  'live',
  'rejected',
  'cancelled',
  'ended',
  'disabled',
  'archived',
]);

export const EventJoinStatus = z.enum([
  'requested',
  'approved',
  'declined',
  'waitlisted',
  'cancelled',
  'removed',
]);

export const EventRatingTag = z.enum(['well_organised', 'felt_safe', 'felt_unsafe']);
export const HostApplicationStatus = z.enum(['pending', 'approved', 'declined', 'needs_info']);
export const EventSection = z.enum(['today', 'weekend', 'week', 'later']);

/** Limits the clients and the server share. */
export const EVENT_LIMITS = Object.freeze({
  titleMax: 80,
  descriptionMax: 1500,
  rulesMax: 600,
  addressMax: 300,
  bioMax: 500,
  noteMax: 300,
  capacityMax: 500,
  costMaxInr: 100_000,
  minAgeMin: 18,
  minAgeMax: 30,
  categoriesPerHost: 12,
});

/** The sentence every paid event shows (ADR 0109). The API sends it so a client cannot omit it. */
export const EVENT_PAYMENT_NOTICE =
  "Payments are between you and the host. Vouch doesn't process or refund payments.";

export const EventCost = z.strictObject({
  kind: EventCostKind,
  amountInr: z.int().min(1).max(EVENT_LIMITS.costMaxInr).nullable(),
});

/** A short free-text field: trimmed, one to `max` characters. @param {number} max */
export const eventText = (max) => z.string().trim().min(1).max(max);
