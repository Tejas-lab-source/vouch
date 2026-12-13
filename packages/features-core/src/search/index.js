// @ts-check
import {
  getSearchFilters,
  getSearchSettings,
  likeFromSearch,
  putSearchSettings,
  searchPeople,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFlags, useServices } from '../react.jsx';

/**
 * People Search on the client (Phase 21, ADRs 0087 to 0094). The server decides who may be found
 * and shown; these hooks only carry its answers. Three rules hold here:
 * - what a person types is never kept: a search is a mutation (not a cached query), and the text
 *   never goes into a query key, a log, an analytics event or a monitoring breadcrumb;
 * - there is no count of people anywhere, so none is computed or shown;
 * - the only action on a result is Like, and its answer is always `ok` (it says nothing about the
 *   person).
 */

/** The flag that shows the Search tab (`GET /v1/config` → `flags["search.v1"]`). */
export const SEARCH_FLAG = 'search.v1';

/** The same numbers as the server (a test keeps them equal to the contract). */
export const SEARCH_CLIENT_LIMITS = Object.freeze({
  nameMinLetters: 3,
  minOtherFilters: 2,
  interestsMax: 5,
  maxPages: 2,
});

/** Who can find me, in the order the screens list them (nothing is preselected). */
export const DISCOVERABILITY_OPTIONS = /** @type {const} */ ([
  { value: 'nobody', labelKey: 'search.discover.nobody', bodyKey: 'search.discover.nobodyBody' },
  {
    value: 'my_college',
    labelKey: 'search.discover.myCollege',
    bodyKey: 'search.discover.myCollegeBody',
  },
  {
    value: 'all_colleges',
    labelKey: 'search.discover.allColleges',
    bodyKey: 'search.discover.allCollegesBody',
  },
]);

/** The query keys of Search (settings and filters only; never a query). */
export const searchKeys = Object.freeze({
  settings: () => /** @type {const} */ (['vouch', 'search', 'settings']),
  filters: () => /** @type {const} */ (['vouch', 'search', 'filters']),
});

/** Whether Search is on for me. */
export function useSearchEnabled() {
  return new Map(Object.entries(useFlags())).get(SEARCH_FLAG) === true;
}

/**
 * @typedef {{ name?: string, collegeId?: string, gradYear?: number | string, course?: number | string, ageMin?: number | string, ageMax?: number | string, interests?: number[], homeState?: string }} SearchForm
 */

/** @param {unknown} value */
const filled = (value) => value !== undefined && value !== null && value !== '';

/** The letters a person typed, in any script. @param {string | undefined} text */
export const nameLetters = (text) => (text ?? '').match(/\p{L}/gu)?.length ?? 0;

/**
 * Whether the form is enough to search: a name of at least 3 letters, or at least 2 other filters
 * (the age bounds count as one). Used to show the hint before any request is made.
 * @param {SearchForm} form
 * @returns {boolean}
 */
export function searchIsAllowed(form) {
  if (nameLetters(form.name) >= SEARCH_CLIENT_LIMITS.nameMinLetters) return true;
  const others = [
    filled(form.collegeId),
    filled(form.gradYear),
    filled(form.course),
    filled(form.ageMin) || filled(form.ageMax),
    (form.interests?.length ?? 0) > 0,
    filled(form.homeState),
  ].filter(Boolean).length;
  return others >= SEARCH_CLIENT_LIMITS.minOtherFilters;
}

/**
 * The request query for a form: only the filters that are set.
 * @param {SearchForm} form @param {number} [page]
 */
export function toSearchQuery(form, page = 1) {
  /** @type {Record<string, string | number>} */
  const query = {};
  const name = form.name?.trim();
  if (name) query.name = name;
  if (filled(form.collegeId)) query.collegeId = /** @type {string} */ (form.collegeId);
  if (filled(form.gradYear)) query.gradYear = Number(form.gradYear);
  if (filled(form.course)) query.course = Number(form.course);
  if (filled(form.ageMin)) query.ageMin = Number(form.ageMin);
  if (filled(form.ageMax)) query.ageMax = Number(form.ageMax);
  if ((form.interests?.length ?? 0) > 0) {
    query.interests = /** @type {number[]} */ (form.interests).join(',');
  }
  if (filled(form.homeState)) query.homeState = /** @type {string} */ (form.homeState);
  if (page > 1) query.page = page;
  return query;
}

/**
 * What kind of problem an error is, for the screen to explain it in a generic way (never why).
 * @param {unknown} error
 * @returns {'restricted' | 'disabled' | 'limit' | 'invalid' | 'incomplete' | 'offline' | 'error'}
 */
export function searchErrorKind(error) {
  const code = /** @type {{ code?: string } | null} */ (error)?.code;
  switch (code) {
    case 'FEATURE_RESTRICTED':
      return 'restricted';
    case 'FEATURE_DISABLED':
      return 'disabled';
    case 'RATE_LIMITED':
      return 'limit';
    case 'VALIDATION_FAILED':
      return 'invalid';
    case 'PROFILE_INCOMPLETE':
      return 'incomplete';
    default:
      break;
  }
  return error instanceof TypeError || code === 'NETWORK_ERROR' ? 'offline' : 'error';
}

/**
 * Which screen the Search tab shows.
 * @param {{ enabled: boolean, settings: any, loading: boolean, errorKind: ReturnType<typeof searchErrorKind> | null }} input
 * @returns {'disabled' | 'loading' | 'restricted' | 'choose' | 'ready'}
 */
export function searchViewState({ enabled, settings, loading, errorKind }) {
  if (!enabled || errorKind === 'disabled' || settings?.enabled === false) return 'disabled';
  if (loading) return 'loading';
  if (errorKind === 'restricted') return 'restricted';
  // Not chosen yet: Search needs the choice first (nothing is preselected).
  if (settings && settings.discoverability === null) return 'choose';
  return 'ready';
}

/** My discoverability choice and whether to show the one-time prompt. @param {{ enabled?: boolean }} [options] */
export function useSearchSettings({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: searchKeys.settings(),
    queryFn: () => getSearchSettings(client),
    enabled,
    retry: false,
  });
}

/** Chooses who can find me, or snoozes the one-time prompt. The answer is the new settings. */
export function useUpdateSearchSettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ discoverability?: 'nobody' | 'my_college' | 'all_colleges', snoozePrompt?: true }} body */
    mutationFn: (body) => putSearchSettings(client, { body }),
    onSuccess: (settings) => queryClient.setQueryData(searchKeys.settings(), settings),
  });
}

/** The filter panel's colleges, years and limits. @param {{ enabled?: boolean }} [options] */
export function useSearchFilters({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: searchKeys.filters(),
    queryFn: () => getSearchFilters(client),
    enabled,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * Runs one search. A mutation on purpose: nothing is cached or persisted, and the form is never
 * put in a key. `mutate({ form, page })`.
 */
export function useSearchPeople() {
  const { client } = useServices();
  return useMutation({
    /** @param {{ form: SearchForm, page?: number }} input */
    mutationFn: ({ form, page }) =>
      searchPeople(client, {
        query: /** @type {any} */ (toSearchQuery(form, page ?? 1)),
      }),
  });
}

/** Likes a person from the results. The answer is always `ok`, so the screen shows "Liked" at once. */
export function useSearchLike() {
  const { client } = useServices();
  return useMutation({
    /** @param {string} targetId  The person's public id. */
    mutationFn: (targetId) => likeFromSearch(client, { params: { targetId }, body: {} }),
  });
}
