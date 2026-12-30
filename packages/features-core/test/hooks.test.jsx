// @ts-check
import { keys } from '@vouch/api-client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  createLogAnalytics,
  errorKey,
  fitWithin,
  mergePage,
  needsProfileUpgrade,
  nextOnboardingStep,
  sanitizeProps,
  uploadPhoto,
  useDeck,
  useDeletePhoto,
  useMyProfile,
  useOnboarding,
  useReorderPhotos,
  useSwipe,
  useUnmatch,
  useMatches,
} from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const ID = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-${String(n).padStart(12, '0')}`;
const card = (/** @type {number} */ n) => ({
  userId: ID(n),
  name: `P${n}`,
  age: 20,
  gender: 0,
  collegeName: 'Northfield',
  bio: null,
  photos: [{ w400: 'http://cdn/a_400.webp', w1080: 'http://cdn/a_1080.webp' }],
  sections: [],
});
const photo = (/** @type {number} */ n, status = 'approved', position = n) => ({
  id: ID(n),
  position,
  status,
  urls: status === 'approved' ? { w400: 'http://cdn/x', w1080: 'http://cdn/y' } : null,
});
/** @returns {any} */
const profile = (/** @type {Partial<any>} */ over = {}) => ({
  userId: ID(900),
  status: 'pending',
  name: 'Asha',
  gender: 0,
  interestedIn: [1],
  bio: null,
  age: 21,
  minAge: 18,
  maxAge: 30,
  photos: [],
  sections: [],
  missing: ['photos'],
  ...over,
});

const serverError = () =>
  /** @type {[number, unknown]} */ ([503, { error: { code: 'UNAVAILABLE', message: 'x' } }]);

/** A 503 after a short delay, so the optimistic state is observable. */
const slowServerError = async () => {
  await new Promise((resolve) => setTimeout(resolve, 150));
  return serverError();
};

describe('photo upload state machine', () => {
  /** The platform part: only `prepare` (ADR 0146: the bytes go to the API, not to storage). */
  const io = () => ({
    prepare: vi.fn(async () => ({
      body: new Blob(['bytes'], { type: 'image/jpeg' }),
      contentType: /** @type {const} */ ('image/jpeg'),
      sizeBytes: 5,
    })),
  });
  const presign = (/** @type {number} */ n) => () =>
    /** @type {[number, unknown]} */ ([
      201,
      {
        uploadId: ID(n),
        url: 'http://storage/put',
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg', 'content-length': '5' },
        expiresAt: '2026-11-22T10:00:00.000Z',
      },
    ]);
  const stored = (/** @type {number} */ n) => () =>
    /** @type {[number, unknown]} */ ([200, { uploadId: ID(n), stored: true }]);

  it('goes preparing → uploading → confirming → processing → approved, sending the bytes to the API', async () => {
    const api = fakeApi({
      'POST /v1/media/uploads': presign(1),
      'PUT /v1/media/uploads/:id/content': stored(1),
      'POST /v1/media/uploads/:id/confirm': () => [202, { uploadId: ID(1), status: 'processing' }],
      'GET /v1/me/profile': (_b, n) => [
        200,
        profile({ photos: [photo(1, n < 1 ? 'pending' : 'approved')] }),
      ],
    });
    /** @type {string[]} */
    const seen = [];
    const { state } = await uploadPhoto({
      client: api.client,
      io: io(),
      file: {},
      sleep: async () => {},
      onState: (s) => seen.push(s.phase === 'uploading' ? `uploading ${s.progress}` : s.phase),
    });
    expect(state).toMatchObject({ phase: 'approved', photoId: ID(1) });
    expect([...new Set(seen)]).toEqual([
      'preparing',
      'uploading 0',
      'uploading 1',
      'confirming',
      'processing',
      'approved',
    ]);
    expect(api.count('GET /v1/me/profile')).toBe(2);
    // The image went to our API as raw JPEG bytes, never to the storage URL.
    const sent = api.calls.find((c) => c.route === 'PUT /v1/media/uploads/:id/content');
    expect(sent?.headers['content-type']).toBe('image/jpeg');
    expect(sent?.body).toBeInstanceOf(Blob);
  });

  it('a failed send ends in failed with its reason; a retry creates again; a failed confirm retries only the confirm', async () => {
    const api = fakeApi({
      'POST /v1/media/uploads': presign(2),
      'PUT /v1/media/uploads/:id/content': (_b, n) =>
        n === 0
          ? [413, { error: { code: 'FILE_TOO_LARGE', message: 'x' } }]
          : [200, { uploadId: ID(2), stored: true }],
      'POST /v1/media/uploads/:id/confirm': (_b, n) =>
        n === 0 ? serverError() : [202, { uploadId: ID(2), status: 'rejected' }],
    });
    const files = io();
    const first = await uploadPhoto({ client: api.client, io: files, file: {}, onState: () => {} });
    expect(first).toMatchObject({ state: { phase: 'failed' }, uploadId: null });
    expect(errorKey(first.state.error)).toBe('upload.error.tooLarge');
    const second = await uploadPhoto({
      client: api.client,
      io: files,
      file: {},
      onState: () => {},
    });
    expect(second).toMatchObject({ state: { phase: 'failed' }, uploadId: ID(2) }); // confirm 503
    const third = await uploadPhoto({
      client: api.client,
      io: files,
      file: {},
      resume: { uploadId: ID(2) },
      onState: () => {},
    });
    expect(third.state.phase).toBe('rejected');
    expect(api.count('POST /v1/media/uploads')).toBe(2); // not again on the confirm retry
    expect(api.count('PUT /v1/media/uploads/:id/content')).toBe(2);
  });

  it('stops polling after the timeout and reports pending (held for review)', async () => {
    const api = fakeApi({
      'POST /v1/media/uploads': presign(3),
      'PUT /v1/media/uploads/:id/content': stored(3),
      'POST /v1/media/uploads/:id/confirm': () => [202, { uploadId: ID(3), status: 'processing' }],
      'GET /v1/me/profile': () => [200, profile({ photos: [photo(3, 'pending')] })],
    });
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { state } = await uploadPhoto({
      client: api.client,
      io: io(),
      file: {},
      pollTimeoutMs: 3000,
      sleep: async (ms) => {
        now += ms;
      },
      onState: () => {},
    });
    vi.restoreAllMocks();
    expect(state.phase).toBe('pending');
  });

  it('fits images within 2048 px on the long edge, never upscaling', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2048, height: 1536 });
    expect(fitWithin(3000, 6000)).toEqual({ width: 1024, height: 2048 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('deck and swipe', () => {
  it('removes the card at once; a 5xx is retried with the same swipeId, then the card comes back in place', async () => {
    const api = fakeApi({
      'GET /v1/deck': () => [200, { cards: [card(1), card(2), card(3), card(4), card(5)] }],
      'POST /v1/swipes': slowServerError,
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(
      () => ({ deck: useDeck(), swipe: useSwipe({ retryDelayMs: 1 }) }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.deck.cards).toHaveLength(5));
    /** @type {Promise<unknown>} */
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.swipe.like(/** @type {any} */ (card(2)));
    });
    await waitFor(() =>
      expect(result.current.deck.cards.map((c) => c.name)).toEqual(['P1', 'P3', 'P4', 'P5']),
    );
    await act(async () => {
      await pending;
    });
    const swipes = api.calls.filter((c) => c.route === 'POST /v1/swipes');
    expect(swipes).toHaveLength(3);
    expect(new Set(swipes.map((c) => c.body.swipeId)).size).toBe(1);
    await waitFor(() =>
      expect(result.current.deck.cards.map((c) => c.name)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5']),
    );
  });

  it('a card the server refuses (NOT_SERVED) is not put back', async () => {
    const api = fakeApi({
      'GET /v1/deck': () => [200, { cards: [card(1), card(2), card(3), card(4), card(5)] }],
      'POST /v1/swipes': () => [409, { error: { code: 'NOT_SERVED', message: 'x' } }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ deck: useDeck(), swipe: useSwipe() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.deck.cards).toHaveLength(5));
    await act(async () => {
      await result.current.swipe.pass(/** @type {any} */ (card(1)));
    });
    await waitFor(() =>
      expect(result.current.deck.cards.map((c) => c.name)).toEqual(['P2', 'P3', 'P4', 'P5']),
    );
    expect(api.count('POST /v1/swipes')).toBe(1);
  });

  it('a like that matches calls onMatch, tracks swipe and match, and refreshes matches', async () => {
    const api = fakeApi({
      'GET /v1/deck': () => [200, { cards: [card(1), card(2), card(3), card(4), card(5)] }],
      'POST /v1/swipes': () => [200, { matched: true, matchId: ID(77) }],
    });
    const { Wrapper, tracked, queryClient } = wrapper(api);
    const onMatch = vi.fn();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => ({ deck: useDeck(), swipe: useSwipe({ onMatch }) }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.deck.cards).toHaveLength(5));
    await act(async () => {
      await result.current.swipe.like(/** @type {any} */ (card(1)));
    });
    expect(onMatch).toHaveBeenCalledWith({ matchId: ID(77), card: card(1) });
    expect(tracked).toEqual([
      'deck_viewed {"cards":5}',
      'swipe {"direction":"like"}',
      'match {"source":"swipe"}',
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.matches() });
  });

  it('fetches the next page when 3 cards remain, drops duplicates, and is caught up when nothing new comes', async () => {
    const api = fakeApi({
      'GET /v1/deck': (_b, n) => [
        200,
        {
          cards:
            n === 0
              ? [card(1), card(2), card(3), card(4)]
              : n === 1
                ? [card(4), card(5)]
                : [card(5)],
        },
      ],
      'POST /v1/swipes': () => [200, { matched: false, matchId: null }],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ deck: useDeck(), swipe: useSwipe() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.deck.cards).toHaveLength(4));
    expect(api.count('GET /v1/deck')).toBe(1); // 4 > 3: no prefetch yet
    await act(async () => {
      await result.current.swipe.pass(/** @type {any} */ (card(1)));
    });
    await waitFor(() =>
      expect(result.current.deck.cards.map((c) => c.name)).toEqual(['P2', 'P3', 'P4', 'P5']),
    );
    for (const n of [2, 3, 4, 5]) {
      await act(async () => {
        await result.current.swipe.pass(/** @type {any} */ (card(n)));
      });
    }
    await waitFor(() => expect(result.current.deck.exhausted).toBe(true));
    expect(result.current.deck.cards).toEqual([]);
  });

  it('mergePage never re-adds a card swiped while a page was in flight', () => {
    const deck = { cards: [card(2)], removed: [ID(1)], exhausted: false };
    expect(
      mergePage(
        /** @type {any} */ (deck),
        /** @type {any} */ ([card(1), card(2), card(3)]),
      ).cards.map((c) => c.name),
    ).toEqual(['P2', 'P3']);
  });
});

describe('profile photos and matches', () => {
  it('reorder is optimistic and rolled back when the server refuses', async () => {
    const api = fakeApi({
      'GET /v1/me/profile': () => [200, profile({ photos: [photo(1), photo(2)] })],
      'PUT /v1/me/photos/order': async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return [400, { error: { code: 'VALIDATION_FAILED', message: 'x' } }];
      },
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ me: useMyProfile(), reorder: useReorderPhotos() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.me.data?.photos).toHaveLength(2));
    const order = () => result.current.me.data?.photos.map((/** @type {any} */ p) => p.id);
    /** @type {Promise<unknown>} */
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.reorder.mutateAsync([ID(2), ID(1)]).catch(() => {});
    });
    await waitFor(() => expect(order()).toEqual([ID(2), ID(1)])); // optimistic
    await act(async () => {
      await pending;
    });
    await waitFor(() => expect(order()).toEqual([ID(1), ID(2)])); // rolled back
    expect(api.calls.find((c) => c.route === 'PUT /v1/me/photos/order')?.body).toEqual({
      photoIds: [ID(2), ID(1)],
    });
  });

  it('delete removes the photo at once and restores it on error', async () => {
    const api = fakeApi({
      'GET /v1/me/profile': () => [200, profile({ photos: [photo(1), photo(2)] })],
      'DELETE /v1/me/photos/:id': slowServerError,
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ me: useMyProfile(), del: useDeletePhoto() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.me.data?.photos).toHaveLength(2));
    /** @type {Promise<unknown>} */
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.del.mutateAsync(ID(1)).catch(() => {});
    });
    await waitFor(() => expect(result.current.me.data?.photos).toHaveLength(1));
    await act(async () => {
      await pending;
    });
    await waitFor(() => expect(result.current.me.data?.photos).toHaveLength(2));
  });

  it('unmatch takes the match out of the list', async () => {
    const summary = (/** @type {number} */ n) => ({
      matchId: ID(n),
      conversationId: ID(n),
      user: card(n),
      createdAt: '2026-11-22T10:00:00.000Z',
    });
    const api = fakeApi({
      'GET /v1/matches': () => [200, { items: [summary(1), summary(2)], nextCursor: null }],
      'POST /v1/matches/:id/unmatch': () => [
        200,
        { matchId: ID(1), unmatchedAt: '2026-11-22T10:00:00.000Z' },
      ],
    });
    const { Wrapper } = wrapper(api);
    const { result } = renderHook(() => ({ list: useMatches(), unmatch: useUnmatch() }), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.list.matches).toHaveLength(2));
    await act(async () => {
      await result.current.unmatch.mutateAsync(ID(1));
    });
    expect(result.current.list.matches.map((m) => m.matchId)).toContain(ID(2));
    expect(api.calls.find((c) => c.route === 'POST /v1/matches/:id/unmatch')).toBeTruthy();
  });
});

describe('onboarding', () => {
  /** @param {Record<string, unknown>} [over] */
  const full = (over = {}) =>
    profile({
      missing: [],
      missingRequirements: [],
      onboarding: { step: 12, completedAt: null },
      ...over,
    });

  it('derives the screen from the saved step, never past a missing requirement', () => {
    expect(nextOnboardingStep(profile({ name: null, missing: ['name'] }))).toBe('basics');
    // Saved step 9, but the bio (screen 6) is still missing: held at the bio.
    expect(
      nextOnboardingStep(
        profile({
          missing: [],
          missingRequirements: ['bio', 'interests'],
          onboarding: { step: 9, completedAt: null },
        }),
      ),
    ).toBe('bio');
    expect(
      nextOnboardingStep(
        profile({
          missing: ['photos'],
          missingRequirements: ['photos', 'bio'],
          onboarding: { step: 9, completedAt: null },
        }),
      ),
    ).toBe('photos');
    expect(nextOnboardingStep(full({ onboarding: { step: 9, completedAt: null } }))).toBe(
      'lifestyle',
    );
    expect(nextOnboardingStep(full())).toBe('summary');
    expect(
      nextOnboardingStep(
        full({ onboarding: { step: 12, completedAt: '2026-12-05T10:00:00.000Z' } }),
      ),
    ).toBe('done');
  });

  it('an older account that only lacks the new fields gets the upgrade screen', () => {
    const old = profile({
      missing: [],
      missingRequirements: ['lookingFor', 'bio'],
      onboarding: { step: 0, completedAt: null },
    });
    expect(needsProfileUpgrade(old)).toBe(true);
    expect(nextOnboardingStep(old)).toBe('upgrade');
    // A new account in the middle of onboarding (old requirements met, step saved) is not one.
    const fresh = profile({
      missing: [],
      missingRequirements: ['bio'],
      onboarding: { step: 5, completedAt: null },
    });
    expect(needsProfileUpgrade(fresh)).toBe(false);
    expect(nextOnboardingStep(fresh)).toBe('photos');
    expect(needsProfileUpgrade(full())).toBe(false);
  });

  it('saves each step on the server, so a new device resumes there', async () => {
    let saved = 0;
    const api = fakeApi({
      'GET /v1/me/profile': () => [
        200,
        full({ onboarding: { step: saved || 1, completedAt: null } }),
      ],
      'PUT /v1/me/onboarding/step': (/** @type {any} */ body) => {
        saved = body.step;
        return [200, { step: saved, completedAt: null }];
      },
    });
    const { Wrapper, tracked } = wrapper(api);
    const { result } = renderHook(() => useOnboarding(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.step).toBe('basics'));
    await act(async () => {
      await result.current.next();
    });
    expect(saved).toBe(2);
    await waitFor(() => expect(result.current.step).toBe('interestedIn'));
    expect(tracked).toContain('onboarding_step_completed {"step":"basics"}');
    await act(async () => {
      await result.current.back();
    });
    expect(saved).toBe(1);
  });

  it('finish asks the server to complete onboarding', async () => {
    const api = fakeApi({
      'GET /v1/me/profile': () => [200, full()],
      'POST /v1/me/onboarding/complete': () => [
        200,
        { completedAt: '2026-12-05T10:00:00.000Z', status: 'pending' },
      ],
    });
    const { Wrapper, tracked } = wrapper(api);
    const { result } = renderHook(() => useOnboarding(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.step).toBe('summary'));
    await act(async () => {
      await result.current.finish();
    });
    expect(api.calls.some((c) => c.route === 'POST /v1/me/onboarding/complete')).toBe(true);
    expect(tracked).toContain('onboarding_completed {}');
  });
});

describe('analytics', () => {
  it('records allow-listed properties only, so nothing personal can be logged', () => {
    expect(
      sanitizeProps({ step: 'photos', direction: 'sideways', cards: 3, email: 'a@b.c' }),
    ).toEqual({ step: 'photos', cards: 3 });
    /** @type {string[]} */
    const lines = [];
    const analytics = createLogAnalytics((line) => lines.push(line));
    analytics.track('swipe', { direction: 'like', name: 'Asha' });
    analytics.track(/** @type {any} */ ('made_up'));
    expect(lines).toEqual(['[analytics] swipe {"direction":"like"}']);
  });
});
