// @ts-check
import { SEARCH_LIMITS } from '@vouch/contracts';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  SEARCH_CLIENT_LIMITS,
  searchErrorKind,
  searchIsAllowed,
  searchViewState,
  toSearchQuery,
  useSearchLike,
  useSearchPeople,
} from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

describe('search client rules (Phase 21)', () => {
  it('has the same limits as the contract', () => {
    expect(SEARCH_CLIENT_LIMITS.nameMinLetters).toBe(SEARCH_LIMITS.nameMinLetters);
    expect(SEARCH_CLIENT_LIMITS.minOtherFilters).toBe(SEARCH_LIMITS.minOtherFilters);
    expect(SEARCH_CLIENT_LIMITS.interestsMax).toBe(SEARCH_LIMITS.interestsMax);
    expect(SEARCH_CLIENT_LIMITS.maxPages).toBe(SEARCH_LIMITS.maxPages);
  });

  it('needs a name of 3 letters, or 2 other filters (the age bounds count as one)', () => {
    expect(searchIsAllowed({})).toBe(false);
    expect(searchIsAllowed({ name: 'Ab' })).toBe(false);
    expect(searchIsAllowed({ name: ' a b ' })).toBe(false);
    expect(searchIsAllowed({ name: 'Abc' })).toBe(true);
    expect(searchIsAllowed({ name: 'अनुज' })).toBe(true);
    expect(searchIsAllowed({ course: 3 })).toBe(false);
    expect(searchIsAllowed({ course: 3, homeState: 'IN-MH' })).toBe(true);
    expect(searchIsAllowed({ ageMin: 20, ageMax: 25 })).toBe(false);
    expect(searchIsAllowed({ ageMin: 20, ageMax: 25, course: 3 })).toBe(true);
    expect(searchIsAllowed({ interests: [101], gradYear: 2027 })).toBe(true);
  });

  it('builds a query with only the filters that are set', () => {
    expect(toSearchQuery({ name: '  Sneha ', course: '3', interests: [101, 202] })).toEqual({
      name: 'Sneha',
      course: 3,
      interests: '101,202',
    });
    expect(toSearchQuery({ name: 'Sneha' }, 2)).toEqual({ name: 'Sneha', page: 2 });
    expect(toSearchQuery({ name: '', homeState: '' })).toEqual({});
  });

  it('explains errors generically, never why', () => {
    expect(searchErrorKind({ code: 'FEATURE_RESTRICTED' })).toBe('restricted');
    expect(searchErrorKind({ code: 'FEATURE_DISABLED' })).toBe('disabled');
    expect(searchErrorKind({ code: 'PROFILE_INCOMPLETE' })).toBe('incomplete');
    expect(searchErrorKind({ code: 'RATE_LIMITED' })).toBe('limit');
    expect(searchErrorKind({ code: 'VALIDATION_FAILED' })).toBe('invalid');
    expect(searchErrorKind(new TypeError('x'))).toBe('offline');
    expect(searchErrorKind({ code: 'INTERNAL' })).toBe('error');
  });

  it('picks the screen: off, loading, restricted, choose first, ready', () => {
    const base = {
      enabled: true,
      settings: { enabled: true, discoverability: 'nobody' },
      loading: false,
      errorKind: null,
    };
    expect(searchViewState({ ...base, enabled: false })).toBe('disabled');
    expect(searchViewState({ ...base, settings: { enabled: false, discoverability: null } })).toBe(
      'disabled',
    );
    expect(searchViewState({ ...base, loading: true })).toBe('loading');
    expect(searchViewState({ ...base, errorKind: 'restricted' })).toBe('restricted');
    expect(searchViewState({ ...base, settings: { enabled: true, discoverability: null } })).toBe(
      'choose',
    );
    expect(searchViewState(base)).toBe('ready');
  });
});

describe('search hooks (Phase 21)', () => {
  it('a search is not cached: the text never reaches the query cache or analytics', async () => {
    const api = fakeApi({
      'GET /v1/search/people': () => [200, { results: [], hasMore: false }],
    });
    const { Wrapper, queryClient, tracked } = wrapper(api);
    const { result } = renderHook(() => useSearchPeople(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.mutateAsync({ form: { name: 'Sneha', course: 3 } });
    });
    const url = api.calls[0];
    expect(url?.route).toBe('GET /v1/search/people');
    expect(
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.queryKey),
      ),
    ).not.toMatch(/sneha/i);
    expect(
      JSON.stringify(
        queryClient
          .getMutationCache()
          .getAll()
          .map((m) => m.options.mutationKey ?? null),
      ),
    ).not.toMatch(/sneha/i);
    expect(tracked.join()).not.toMatch(/sneha/i);
  });

  it('like posts to the target and the answer is always ok', async () => {
    const api = fakeApi({
      'POST /v1/search/like/0123456789abcdefghijkl': () => [200, { ok: true }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => useSearchLike(), { wrapper: Wrapper });
    act(() => result.current.mutate('0123456789abcdefghijkl'));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ ok: true });
  });
});
