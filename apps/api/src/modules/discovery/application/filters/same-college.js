// @ts-check
import { filterStep } from './filter.js';

/**
 * "Only my college" (Phase 15A, ADR 0029): when either person turned it on, both must be at
 * the same college. The candidate query applies the same rule; this step keeps it true for
 * any other candidate source.
 */
export const sameCollege = () =>
  filterStep(
    'discovery.sameCollege',
    55,
    'only_my_college',
    ({ viewer }) =>
      (c) =>
        !(viewer.onlyMyCollege || c.onlyMyCollege) || c.collegeId === viewer.collegeId,
  );
