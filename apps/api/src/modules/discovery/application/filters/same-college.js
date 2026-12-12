// @ts-check
import { collegeAllowed } from '../../domain/college.js';
import { filterStep } from './filter.js';

/**
 * The college rules (Phase 24, ADR 0115; replaces the bilateral "only my college" of Phase 15A):
 * the viewer's college filter, locked to their own college when their visibility is
 * `my_college`, and the candidate's college visibility, which no viewer setting can bypass. The
 * candidate query applies the same rule; this step keeps it true for any other candidate source.
 */
export const sameCollege = () =>
  filterStep(
    'discovery.sameCollege',
    55,
    'only_my_college',
    ({ viewer }) =>
      (c) =>
        collegeAllowed(viewer, c),
  );
