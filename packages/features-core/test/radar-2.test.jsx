// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  campusMapLayout,
  geohashBox,
  presenceLeft,
  radarDeck,
  radarHomeState,
  radarSearchState,
  useRadarLikes,
  useRadarOnboarding,
  useRadarSearch,
  useRadarSwipe,
} from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const SETTINGS = { consent: true, visibility: 'all_students' };

describe('Radar 2.0 home state (Phase 29F)', () => {
  /** @param {Partial<Parameters<typeof radarHomeState>[0]>} extra */
  const state = (extra) =>
    radarHomeState({
      enabled: true,
      settings: SETTINGS,
      presence: { on: true, live: 'visible' },
      errors: [],
      permission: 'granted',
      loading: false,
      ...extra,
    });

  it('walks the gates in order', () => {
    expect(state({ enabled: false })).toBe('disabled');
    expect(state({ errors: ['restricted'] })).toBe('restricted');
    expect(state({ loading: true })).toBe('loading');
    expect(state({ settings: { consent: false } })).toBe('consent');
    expect(state({ settings: { consent: true, visibility: 'nobody' } })).toBe('visibility');
    expect(state({ permission: 'denied' })).toBe('permission');
    expect(state({ presence: { on: false } })).toBe('off');
    expect(state({ errors: ['offline'] })).toBe('offline');
    expect(state({ errors: ['accuracy'] })).toBe('accuracy');
    expect(state({ presence: { on: true, live: 'hidden' } })).toBe('hidden');
    expect(state({ presence: { on: true, live: 'waiting' } })).toBe('waiting');
    expect(state({})).toBe('on');
  });

  it('search states', () => {
    expect(radarSearchState({ isPending: true })).toBe('searching');
    expect(radarSearchState({ isPending: false })).toBe('idle');
    expect(radarSearchState({ isPending: false, data: { state: 'hidden', cards: [] } })).toBe(
      'hidden',
    );
    expect(radarSearchState({ isPending: false, data: { state: 'waiting', cards: [] } })).toBe(
      'waiting',
    );
    expect(radarSearchState({ isPending: false, data: { state: 'visible', cards: [] } })).toBe(
      'empty',
    );
    expect(radarSearchState({ isPending: false, data: { state: 'visible', cards: [1] } })).toBe(
      'results',
    );
  });

  it('the deck leaves out answered and matched people', () => {
    const cards = [
      { card: { userId: 'a' } },
      { card: { userId: 'b' }, relation: 'matched' },
      { card: { userId: 'c' } },
    ];
    expect(radarDeck(cards, new Set(['a'])).map((c) => c.card.userId)).toEqual(['c']);
  });

  it('time left in whole hours and minutes', () => {
    expect(presenceLeft(12 * 3_600_000)).toEqual({ hours: 12, minutes: 0 });
    expect(presenceLeft(61 * 60_000 + 1)).toEqual({ hours: 1, minutes: 2 });
    expect(presenceLeft(-5)).toEqual({ hours: 0, minutes: 0 });
  });
});

describe('the campus map (Phase 29F, ADR 0135)', () => {
  it('decodes a geohash cell to its box', () => {
    expect(geohashBox('s')).toEqual({ south: 0, north: 45, west: 0, east: 45 });
    const box = geohashBox('tdr1y7c');
    // Precision 7: about 150 m across.
    expect((box?.east ?? 0) - (box?.west ?? 0)).toBeCloseTo(360 / 2 ** 18, 10);
    expect((box?.north ?? 0) - (box?.south ?? 0)).toBeCloseTo(180 / 2 ** 17, 10);
    expect(geohashBox('ta!')).toBeNull();
  });

  it('lays areas out inside the box with their levels, and nothing else', () => {
    const layout = campusMapLayout(
      [
        { id: 'x', name: 'Library', cells: ['tdr1y7c', 'tdr1y7f'], activity: 'busy' },
        { id: 'y', name: 'Canteen', cells: ['tdr1y7d'], activity: null },
        { id: 'z', name: 'Broken', cells: ['!!'], activity: 'very_busy' },
      ],
      { width: 300, height: 200, pad: 10 },
    );
    expect(layout.shapes.map((s) => s.id)).toEqual(['x', 'y']);
    for (const shape of layout.shapes) {
      expect(Object.keys(shape).sort()).toEqual(['activity', 'id', 'label', 'name', 'rects']);
      for (const r of shape.rects) {
        expect(r.x).toBeGreaterThanOrEqual(9.99);
        expect(r.y).toBeGreaterThanOrEqual(9.99);
        expect(r.x + r.w).toBeLessThanOrEqual(290.01);
        expect(r.y + r.h).toBeLessThanOrEqual(190.01);
      }
    }
    expect(campusMapLayout([]).shapes).toEqual([]);
  });
});

describe('Radar 2.0 hooks (Phase 29F)', () => {
  it('Start Searching posts an empty body and keeps the answer off the query cache', async () => {
    const api = fakeApi({
      'POST /v1/radar/search': () => [200, { state: 'visible', cards: [] }],
      'GET /v1/radar/presence': () => [
        200,
        { on: true, live: 'visible', enabledUntil: null, visibility: 'all_students' },
      ],
    });
    const { Wrapper, queryClient } = wrapper(api);
    const { result } = renderHook(() => useRadarSearch(), { wrapper: Wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    expect(api.calls.find((c) => c.route === 'POST /v1/radar/search')?.body).toEqual({});
    const cached = queryClient
      .getQueryCache()
      .getAll()
      .map((q) => JSON.stringify(q.state.data ?? null));
    expect(cached.some((d) => d.includes('cards'))).toBe(false);
  });

  it('a swipe sends a fresh swipe id and refreshes Incoming Likes', async () => {
    const api = fakeApi({
      'POST /v1/radar/swipes': () => [200, { matched: true, matchId: 'm1' }],
      'GET /v1/me/radar/likes': () => [200, { items: [], nextCursor: null }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ swipe: useRadarSwipe(), likes: useRadarLikes() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.likes.isSuccess).toBe(true));
    await act(async () => {
      await result.current.swipe.mutateAsync({ targetId: 'u1', direction: 'like' });
      await result.current.swipe.mutateAsync({ targetId: 'u2', direction: 'pass' });
    });
    const bodies = api.calls.filter((c) => c.route === 'POST /v1/radar/swipes').map((c) => c.body);
    expect(bodies.map((b) => b.direction)).toEqual(['like', 'pass']);
    expect(new Set(bodies.map((b) => b.swipeId)).size).toBe(2);
    await waitFor(() => expect(api.count('GET /v1/me/radar/likes')).toBeGreaterThan(1));
  });

  it('Incoming Likes pages with the server cursor', async () => {
    const card = (/** @type {string} */ id) => ({ card: { userId: id } });
    const api = fakeApi({
      'GET /v1/me/radar/likes': (_b, n, url) =>
        n === 0
          ? [200, { items: [card('a')], nextCursor: 'next' }]
          : [200, { items: [card(url.searchParams.get('cursor') ?? '?')], nextCursor: null }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => useRadarLikes(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.likes).toHaveLength(1));
    await act(async () => {
      await result.current.fetchNextPage();
    });
    await waitFor(() =>
      expect(result.current.likes.map((l) => l.card.userId)).toEqual(['a', 'next']),
    );
  });

  it('onboarding with presence turns Radar ON instead of starting a session', async () => {
    const api = fakeApi({
      'POST /v1/me/consents/radar': () => [200, { radarConsent: true, textVersion: 'v' }],
      'PUT /v1/me/radar-settings': () => [200, SETTINGS],
      'PUT /v1/radar/presence': () => [
        200,
        { on: true, live: 'waiting', enabledUntil: null, visibility: 'all_students' },
      ],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => useRadarOnboarding(), { wrapper: Wrapper });
    await act(async () => {
      await result.current({
        consentVersion: 'v',
        visibility: 'all_students',
        markZone: false,
        readPosition: async () => ({ lat: 1, lng: 1, accuracyM: 5 }),
        presence: true,
      });
    });
    expect(api.count('PUT /v1/radar/presence')).toBe(1);
    expect(api.count('POST /v1/radar/session')).toBe(0);
  });
});
