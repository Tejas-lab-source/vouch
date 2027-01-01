// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { gatedJob } from '../../src/platform/boot.js';
import { createQuiet, QUIET_KEY } from '../../src/platform/quiet.js';

/** A tiny Redis stand-in with expiring keys on a fake clock. @param {{ t: number }} clock */
function fakeRedis(clock) {
  /** @type {Map<string, number>} */
  const keys = new Map();
  return {
    keys,
    fail: false,
    async set(
      /** @type {string} */ key,
      /** @type {string} */ _v,
      /** @type {string} */ _px,
      /** @type {number} */ ms,
    ) {
      if (this.fail) throw new Error('down');
      keys.set(key, clock.t + ms);
      return 'OK';
    },
    async exists(/** @type {string} */ key) {
      if (this.fail) throw new Error('down');
      return (keys.get(key) ?? 0) > clock.t ? 1 : 0;
    },
  };
}

const metrics = /** @type {any} */ ({ count: vi.fn() });

describe('Phase 33 Stage 7: quiet time', () => {
  it('is quiet only after nobody has used the app for the set time', async () => {
    const clock = { t: 1_000_000 };
    const redis = fakeRedis(clock);
    const quiet = createQuiet({
      redis: /** @type {any} */ (redis),
      quietAfterMs: 600_000,
      now: () => clock.t,
    });
    expect(quiet.isQuietNow()).toBe(false); // a fresh process skips nothing
    expect(await quiet.isQuiet()).toBe(true); // nobody has used it
    quiet.touch();
    await Promise.resolve();
    expect(redis.keys.has(QUIET_KEY)).toBe(true);
    expect(await quiet.isQuiet()).toBe(false);
    clock.t += 599_000;
    expect(await quiet.isQuiet()).toBe(false);
    clock.t += 6_000;
    expect(await quiet.isQuiet()).toBe(true);
  });

  it('counts the app as in use when Redis fails, and never skips when switched off', async () => {
    const clock = { t: 0 };
    const redis = fakeRedis(clock);
    redis.fail = true;
    const quiet = createQuiet({
      redis: /** @type {any} */ (redis),
      quietAfterMs: 600_000,
      now: () => clock.t,
    });
    expect(await quiet.isQuiet()).toBe(false);
    const off = createQuiet({ redis: /** @type {any} */ (fakeRedis(clock)), quietAfterMs: 0 });
    expect(await off.isQuiet()).toBe(false);
    expect(off.isQuietNow()).toBe(false);
  });

  it('calls listeners when quiet time ends', async () => {
    const clock = { t: 0 };
    const quiet = createQuiet({
      redis: /** @type {any} */ (fakeRedis(clock)),
      quietAfterMs: 60_000,
      now: () => clock.t,
    });
    const woke = vi.fn();
    quiet.onActive(woke);
    await quiet.isQuiet();
    quiet.touch();
    expect(woke).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 33 Stage 7: gated scheduled jobs', () => {
  const quietAs = (/** @type {boolean} */ value) =>
    /** @type {any} */ ({ isQuiet: async () => value });

  it('skips while the feature is off for everyone, runs once it is on', async () => {
    const handler = vi.fn(async () => 'ran');
    let on = false;
    const job = gatedJob({
      gate: { job: 'x', flag: 'f' },
      handler,
      quiet: quietAs(false),
      featureOn: async () => on,
      metrics,
    });
    expect(await job({})).toEqual({ skipped: 'feature_off' });
    on = true;
    expect(await job({})).toBe('ran');
  });

  it('skips while nobody is online, without reading flags', async () => {
    const handler = vi.fn(async () => 'ran');
    const featureOn = vi.fn(async () => true);
    const job = gatedJob({
      gate: { job: 'x', flag: 'f', quiet: 'skip' },
      handler,
      quiet: quietAs(true),
      featureOn,
      metrics,
    });
    expect(await job({})).toEqual({ skipped: 'quiet' });
    expect(featureOn).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps running in quiet time while its `quietUnless` feature could be on', async () => {
    const handler = vi.fn(async () => 'ran');
    const job = gatedJob({
      gate: { job: 'safety.faceTemplateTick', quiet: 'skip', quietUnless: 'auth.face_signup.v1' },
      handler,
      quiet: quietAs(true),
      featureOn: async () => false,
      keepOn: async () => true,
      metrics,
    });
    expect(await job({})).toBe('ran');
  });
});
