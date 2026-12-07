// @ts-check
import { z } from 'zod';
import { Discoverability } from '../common/search.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

/**
 * `search.discoverability_changed.v1` (Phase 21, ADR 0087): a person chose who can find them.
 * Only who and the new value.
 */
export const searchDiscoverabilityChanged = defineEvent({
  name: 'search.discoverability_changed.v1',
  producer: 'search',
  description: 'A person changed who can find them in Search.',
  payload: z.strictObject({
    userId: Uuidv7,
    discoverability: Discoverability,
    changedAt: Timestamp,
  }),
});

/**
 * `search.anomaly.v1` (Phase 21, ADR 0092): a search pattern that looks like stalking or
 * scraping. It carries no query text, no filter and no target: only who, which pattern, how many
 * times in the window, and how many anomalies this person has had lately. Safety may restrict
 * Search for the person (queued for moderator review).
 */
export const searchAnomaly = defineEvent({
  name: 'search.anomaly.v1',
  producer: 'search',
  description: 'A searcher hit an abuse pattern. No query, filter or target data.',
  payload: z.strictObject({
    userId: Uuidv7,
    kind: z.enum(['same_target', 'blocked_or_passed', 'variant_burst', 'limit_hits']),
    count: z.int().min(1).max(100_000),
    windowHours: z.int().min(1).max(168),
    recentAnomalies: z.int().min(1).max(1000),
    at: Timestamp,
  }),
});

export const searchEvents = [searchDiscoverabilityChanged, searchAnomaly];
