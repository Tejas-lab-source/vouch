// @ts-check
import { letterCount, normaliseName } from './name.js';

/**
 * The same numbers as `SEARCH_LIMITS` in the contracts (the domain imports nothing; a test keeps
 * the two equal).
 */
export const SEARCH_LIMITS = Object.freeze({
  nameMinLetters: 3,
  minOtherFilters: 2,
  interestsMax: 5,
});

/**
 * @typedef {object} SearchQuery
 * @property {string | null} nameKey  The normalised first-name key (null when no name).
 * @property {string | null} collegeId
 * @property {number | null} gradYear
 * @property {number | null} course
 * @property {number | null} ageMin
 * @property {number | null} ageMax
 * @property {number[]} interests
 * @property {string | null} homeState
 * @property {number} page
 */

/** The one hint every refusal carries (a fixed text: it never quotes the input). */
export const QUERY_HINT =
  'Add a name of at least 3 letters, or at least two filters (for example college and course).';

/**
 * Validates and normalises a search request (ADR 0090). Returns null when it is too broad: a name
 * under 3 letters, an age range the wrong way round, or neither a name nor two other filters.
 * @param {{ name?: string, collegeId?: string, gradYear?: number, course?: number, ageMin?: number, ageMax?: number, interests?: string, homeState?: string, page?: number }} raw
 * @returns {SearchQuery | null}
 */
export function parseQuery(raw) {
  let nameKey = null;
  if (raw.name !== undefined) {
    if (letterCount(raw.name) < SEARCH_LIMITS.nameMinLetters) return null;
    nameKey = normaliseName(raw.name);
    if (nameKey.length < 2) return null;
  }
  const ageMin = raw.ageMin ?? null;
  const ageMax = raw.ageMax ?? null;
  if (ageMin !== null && (ageMin < 18 || ageMin > 99)) return null;
  if (ageMax !== null && (ageMax < 18 || ageMax > 99)) return null;
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) return null;
  const interests = [
    ...new Set((raw.interests ?? '').split(',').filter(Boolean).map(Number)),
  ].slice(0, SEARCH_LIMITS.interestsMax);
  const query = {
    nameKey,
    collegeId: raw.collegeId ?? null,
    gradYear: raw.gradYear ?? null,
    course: raw.course ?? null,
    ageMin,
    ageMax,
    interests,
    homeState: raw.homeState ?? null,
    page: raw.page ?? 1,
  };
  if (nameKey === null && otherFilterCount(query) < SEARCH_LIMITS.minOtherFilters) return null;
  return query;
}

/** How many non-name filters are set (the two age bounds count as one). @param {SearchQuery} q */
export function otherFilterCount(q) {
  return [
    q.collegeId !== null,
    q.gradYear !== null,
    q.course !== null,
    q.ageMin !== null || q.ageMax !== null,
    q.interests.length > 0,
    q.homeState !== null,
  ].filter(Boolean).length;
}

/** All filters set, name included. @param {SearchQuery} q */
export const filterCount = (q) => otherFilterCount(q) + (q.nameKey === null ? 0 : 1);

/**
 * A canonical text of the filters (page excluded), for the keyed hash in the activity log. The
 * hash cannot be read back; the same query repeats as the same hash.
 * @param {SearchQuery} q
 */
export const canonicalOf = (q) =>
  JSON.stringify([
    q.nameKey,
    q.collegeId,
    q.gradYear,
    q.course,
    q.ageMin,
    q.ageMax,
    [...q.interests].sort((a, b) => a - b),
    q.homeState,
  ]);
