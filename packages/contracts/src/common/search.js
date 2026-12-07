// @ts-check
import { z } from 'zod';

/**
 * People Search constants shared by the API and the clients (Phase 21, ADRs 0087 to 0094).
 */

/** The flag that shows the Search tab (`GET /v1/config` → `flags["search.v1"]`). */
export const SEARCH_FLAG = 'search.v1';
/** The flag that lets an `all_colleges` person be found by other colleges (beta: off). */
export const SEARCH_CROSS_COLLEGE_FLAG = 'search.cross_college';

/**
 * Who can find me in Search (ADR 0087). There is no default: a person must choose, and nothing
 * chosen counts as `nobody`.
 */
export const Discoverability = z.enum(['nobody', 'my_college', 'all_colleges']);

/** What a result says about the searcher's own relation to the person (ADR 0093). */
export const SearchRelation = z.enum(['none', 'liked', 'matched']);

/** Limits the use cases and the clients share (ADR 0090). */
export const SEARCH_LIMITS = Object.freeze({
  nameMinLetters: 3,
  pageSize: 20,
  maxPages: 2,
  minOtherFilters: 2,
  interestsMax: 5,
});
