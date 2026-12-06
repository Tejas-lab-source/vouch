// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

/**
 * `radar.anomaly.v1` (Phase 18, ADR 0069): the radar module saw a pattern that is not a person
 * walking (repeated positions faster than any vehicle on campus). It carries no position, no
 * speed and no place: only that it happened and how many times in the window. Safety counts them
 * and may restrict Radar for the user (queued for moderator review).
 */
export const radarAnomaly = defineEvent({
  name: 'radar.anomaly.v1',
  producer: 'radar',
  description:
    'A Radar user hit the anomaly limit (discarded implausible positions). No position data.',
  payload: z.strictObject({
    userId: Uuidv7,
    kind: z.enum(['speed']),
    count: z.int().min(1).max(1000),
    windowHours: z.int().min(1).max(168),
    at: Timestamp,
  }),
});

export const radarEvents = [radarAnomaly];
