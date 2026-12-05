// @ts-check
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BATCH_MAX, createSignalBuffer, dwellBucket, useCardSignals } from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

describe('signal buffer (Phase 16, ADR 0055)', () => {
  it('buckets time, never seconds', () => {
    expect([0, 1999, 2000, 10_000, 10_001, 60_000].map(dwellBucket)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('queues a card’s kind once, sends in batches of 20, and drops what fails', async () => {
    const sent = /** @type {any[][]} */ ([]);
    let fail = false;
    const buffer = createSignalBuffer({
      enabled: () => true,
      send: async (batch) => {
        if (fail) throw new Error('offline');
        sent.push(batch);
      },
    });
    expect(buffer.add({ targetId: 'a', kind: 'profile_open', dwell: 2 })).toBe(true);
    expect(buffer.add({ targetId: 'a', kind: 'profile_open', dwell: 3 })).toBe(false);
    expect(buffer.add({ targetId: 'a', kind: 'photos_viewed_3plus' })).toBe(true);
    for (let i = 0; i < 45; i += 1) buffer.add({ targetId: `t${i}`, kind: 'profile_open' });
    await buffer.flush();
    expect(sent.every((b) => b.length <= BATCH_MAX)).toBe(true);
    expect(sent.flat()).toHaveLength(47);
    expect(buffer.pending()).toBe(0);
    fail = true;
    buffer.add({ targetId: 'z', kind: 'profile_open' });
    await buffer.flush();
    // The failed batch is gone: nothing is retried or kept.
    expect(buffer.pending()).toBe(0);
  });

  it('a switched-off buffer queues and sends nothing, and empties what it held', async () => {
    let on = true;
    const send = vi.fn(async () => {});
    const buffer = createSignalBuffer({ enabled: () => on, send });
    buffer.add({ targetId: 'a', kind: 'profile_open' });
    on = false;
    expect(buffer.add({ targetId: 'b', kind: 'profile_open' })).toBe(false);
    await buffer.flush();
    expect(send).not.toHaveBeenCalled();
    expect(buffer.pending()).toBe(0);
  });

  it('flushes on its interval', async () => {
    vi.useFakeTimers();
    try {
      const send = vi.fn(async () => {});
      const buffer = createSignalBuffer({ enabled: () => true, send, intervalMs: 5000 });
      buffer.start();
      buffer.add({ targetId: 'a', kind: 'profile_open' });
      await vi.advanceTimersByTimeAsync(5000);
      expect(send).toHaveBeenCalledTimes(1);
      buffer.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

/** A signed-in session, so the config (and its flags) loads. */
const SESSION = /** @type {any} */ ({
  session: { subscribe: () => () => {}, accessToken: () => 'token', end: async () => {} },
});

describe('signal buffer timers in a browser', () => {
  it('the default timers are not called as methods (a browser throws "Illegal invocation")', () => {
    const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
    // Like a browser: these only work when `this` is the window (here: globalThis).
    /** @type {any} */ (globalThis).setInterval = function strictSet(/** @type {any[]} */ ...args) {
      if (this !== globalThis && this !== undefined) throw new TypeError('Illegal invocation');
      return /** @type {any} */ (real.set)(...args);
    };
    /** @type {any} */ (globalThis).clearInterval = function strictClear(
      /** @type {any[]} */ ...args
    ) {
      if (this !== globalThis && this !== undefined) throw new TypeError('Illegal invocation');
      return /** @type {any} */ (real.clear)(...args);
    };
    try {
      const buffer = createSignalBuffer({ send: async () => {}, enabled: () => true });
      expect(() => {
        buffer.start();
        buffer.stop();
      }).not.toThrow();
    } finally {
      globalThis.setInterval = real.set;
      globalThis.clearInterval = real.clear;
    }
  });
});

describe('card signals hook', () => {
  /** @param {boolean} on */
  const config = (on) => ({
    'GET /v1/config': () =>
      /** @type {[number, unknown]} */ ([
        200,
        {
          minSupportedVersion: '1.0.0',
          latestVersion: '1.0.0',
          privacyNoticeVersion: '2026-12-draft-3',
          flags: { 'recs.tracking': on },
        },
      ]),
  });
  const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

  it('reports the profile open time as a bucket, and 3+ photos once, when tracking is on', async () => {
    const api = fakeApi({
      ...config(true),
      'POST /v1/discovery/signals': () => [200, { accepted: 2 }],
    });
    const { Wrapper } = wrapper(api, SESSION);
    const { result, unmount } = renderHook(() => useCardSignals({ userId: 'someone' }), {
      wrapper: Wrapper,
    });
    await vi.waitFor(() => expect(api.count('GET /v1/config')).toBe(1));
    await act(async () => sleep(30));
    act(() => {
      result.current.opened();
      for (const i of [0, 1, 1, 2, 3]) result.current.photoSeen(i);
      result.current.closed();
    });
    // Leaving the screen flushes what is queued.
    unmount();
    await vi.waitFor(() => expect(api.count('POST /v1/discovery/signals')).toBe(1));
    const call = api.calls.find((c) => c.route === 'POST /v1/discovery/signals');
    expect(call?.body.signals).toEqual([
      { targetId: 'someone', kind: 'photos_viewed_3plus' },
      { targetId: 'someone', kind: 'profile_open', dwell: 1 },
    ]);
    // Never a raw time, text or anything beyond the three fields.
    expect(JSON.stringify(call?.body)).not.toMatch(/ms|seconds|time/i);
  });

  it('sends nothing when the server has switched tracking off', async () => {
    const api = fakeApi({
      ...config(false),
      'POST /v1/discovery/signals': () => [200, { accepted: 0 }],
    });
    const { Wrapper } = wrapper(api, SESSION);
    const { result, unmount } = renderHook(() => useCardSignals({ userId: 'someone' }), {
      wrapper: Wrapper,
    });
    await vi.waitFor(() => expect(api.count('GET /v1/config')).toBe(1));
    await act(async () => sleep(30));
    act(() => {
      result.current.opened();
      result.current.photoSeen(0);
      result.current.photoSeen(1);
      result.current.photoSeen(2);
      result.current.closed();
    });
    unmount();
    await sleep(50);
    expect(api.count('POST /v1/discovery/signals')).toBe(0);
  });

  it('sends nothing for a card that is not from the deck', async () => {
    const api = fakeApi({
      ...config(true),
      'POST /v1/discovery/signals': () => [200, { accepted: 0 }],
    });
    const { Wrapper } = wrapper(api, SESSION);
    const { result, unmount } = renderHook(() => useCardSignals({ userId: 'someone' }, false), {
      wrapper: Wrapper,
    });
    await vi.waitFor(() => expect(api.count('GET /v1/config')).toBe(1));
    await act(async () => sleep(30));
    act(() => {
      result.current.opened();
      result.current.closed();
    });
    unmount();
    await sleep(50);
    expect(api.count('POST /v1/discovery/signals')).toBe(0);
  });
});
