// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { assertLive } from '../../src/platform/auth.js';
import {
  createSessionLiveness,
  liveSessionKey,
  markFamiliesRevoked,
  revokedFamilyKey,
  REVOCATION_MARKER_TTL_SECONDS,
} from '../../src/platform/session-liveness.js';

/** A tiny in-memory Redis with the calls the module uses. */
function fakeRedis({ down = false } = {}) {
  /** @type {Map<string, { value: string, ttl: number }>} */
  const data = new Map();
  const fail = () => Promise.reject(new Error('redis down'));
  return {
    data,
    /** @param {...string} keys */
    mget: (...keys) =>
      down ? fail() : Promise.resolve(keys.map((k) => data.get(k)?.value ?? null)),
    /** @param {string} key @param {string} value @param {'EX'} _ex @param {number} ttl */
    set: (key, value, _ex, ttl) => {
      if (down) return fail();
      data.set(key, { value, ttl });
      return Promise.resolve('OK');
    },
    pipeline() {
      /** @type {[string, string, number][]} */
      const queued = [];
      return {
        /** @param {string} key @param {string} value @param {'EX'} _ex @param {number} ttl */
        set(key, value, _ex, ttl) {
          queued.push([key, value, ttl]);
          return this;
        },
        exec: async () => {
          if (down) throw new Error('redis down');
          for (const [key, value, ttl] of queued) data.set(key, { value, ttl });
          return [];
        },
      };
    },
  };
}

const P = /** @type {any} */ ({ userId: 'u1', sessionId: 's1', familyId: 'f1' });

describe('live session checks (ADR 0031)', () => {
  it('a revocation marker refuses at once, without asking Postgres', async () => {
    const redis = fakeRedis();
    const check = vi.fn(async () => ({ live: true }));
    const sessions = createSessionLiveness({
      redis: /** @type {any} */ (redis),
      ttlSeconds: 60,
      check,
    });
    await markFamiliesRevoked(/** @type {any} */ (redis), ['f1'], 'signed_in_elsewhere');
    expect(redis.data.get(revokedFamilyKey('f1'))).toEqual({
      value: 'signed_in_elsewhere',
      ttl: REVOCATION_MARKER_TTL_SECONDS,
    });
    expect(await sessions.check(P)).toEqual({ live: false, reason: 'signed_in_elsewhere' });
    expect(check).not.toHaveBeenCalled();
  });

  it('the marker beats a cached live answer', async () => {
    const redis = fakeRedis();
    const sessions = createSessionLiveness({
      redis: /** @type {any} */ (redis),
      ttlSeconds: 60,
      check: async () => ({ live: true }),
    });
    expect(await sessions.check(P)).toEqual({ live: true });
    expect(redis.data.get(liveSessionKey('s1'))?.value).toBe('1');
    await markFamiliesRevoked(/** @type {any} */ (redis), ['f1'], 'banned');
    expect(await sessions.check(P)).toEqual({ live: false, reason: 'banned' });
  });

  it('caches a live answer for the configured time, and never caches a dead one', async () => {
    const redis = fakeRedis();
    const check = vi.fn(async () => ({ live: true }));
    const sessions = createSessionLiveness({
      redis: /** @type {any} */ (redis),
      ttlSeconds: 45,
      check,
    });
    await sessions.check(P);
    await sessions.check(P);
    expect(check).toHaveBeenCalledTimes(1);
    expect(redis.data.get(liveSessionKey('s1'))?.ttl).toBe(45);

    const dead = createSessionLiveness({
      redis: /** @type {any} */ (fakeRedis()),
      ttlSeconds: 45,
      check: async () => ({ live: false, reason: 'signed_out' }),
    });
    expect(await dead.check(P)).toEqual({ live: false, reason: 'signed_out' });
  });

  it('falls back to Postgres when Redis is down (slower, never wrong)', async () => {
    const check = vi.fn(async () => ({ live: false, reason: 'deleted' }));
    const sessions = createSessionLiveness({
      redis: /** @type {any} */ (fakeRedis({ down: true })),
      ttlSeconds: 60,
      check,
    });
    expect(await sessions.check(P)).toEqual({ live: false, reason: 'deleted' });
    expect(check).toHaveBeenCalledWith('s1', 'u1');
    // Writing markers with Redis down is logged, never thrown.
    const warn = vi.fn();
    await markFamiliesRevoked(
      /** @type {any} */ (fakeRedis({ down: true })),
      ['f1'],
      'x',
      /** @type {any} */ ({ warn }),
    );
    expect(warn).toHaveBeenCalled();
  });

  it('a token without a session id is refused; one without a family id still asks Postgres', async () => {
    const sessions = createSessionLiveness({
      redis: /** @type {any} */ (fakeRedis()),
      ttlSeconds: 60,
      check: async () => ({ live: false, reason: null }),
    });
    expect(await sessions.check({ userId: 'u1' })).toEqual({ live: false, reason: 'signed_out' });
    expect(await sessions.check({ userId: 'u1', sessionId: 's9' })).toEqual({
      live: false,
      reason: 'signed_out',
    });
  });

  it('assertLive maps reasons to errors', async () => {
    /** @param {any} state */
    const with_ = (state) => ({ check: async () => state });
    await expect(assertLive(with_({ live: true }), P)).resolves.toBeUndefined();
    await expect(
      assertLive(with_({ live: false, reason: 'signed_in_elsewhere' }), P),
    ).rejects.toMatchObject({ code: 'SIGNED_IN_ELSEWHERE' });
    await expect(assertLive(with_({ live: false, reason: 'banned' }), P)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(assertLive(undefined, P)).resolves.toBeUndefined();
  });
});
