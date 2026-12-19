// @ts-check

/**
 * The college rules of Phase 24 (ADR 0115): a viewer's college FILTER (who I want to see) and
 * a person's college VISIBILITY (who may see me). Since Phase 27 (ADR 0131) they live in the
 * shared visibility policy (`@vouch/domain/visibility`); this file keeps discovery's imports.
 * The candidate SQL applies the same rule; the Phase 27 equivalence matrix checks both.
 *
 * @typedef {import('@vouch/domain/visibility').CollegeSetting} CollegeSetting
 * @typedef {import('@vouch/domain/visibility').CollegePerson} CollegePerson
 */
export { collegeAllowed, ownCollegeOnly, visibilityOf } from '@vouch/domain/visibility';
