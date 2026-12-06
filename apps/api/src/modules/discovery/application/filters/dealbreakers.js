// @ts-check
import { dealbreakerConflict } from '../../domain/compat.js';
import { filterStep } from './filter.js';

/**
 * Dealbreakers, in both directions (Phase 17, ADR 0059): what the viewer marked "must match"
 * against the candidate, and what the candidate marked against the viewer. Looking for is exact;
 * smoking, diet and relationship style compare groups. A missing, unsure or prefer-not answer
 * never excludes. This is the student's own rule, so it applies even when `recs.ranking.v1` is
 * off.
 */
export const dealbreakers = () =>
  filterStep(
    'discovery.dealbreakers',
    58,
    'dealbreaker',
    ({ viewer }) =>
      (c) =>
        !dealbreakerConflict(viewer, c),
  );
