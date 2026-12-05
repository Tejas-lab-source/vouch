// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 16, Stage 4: what tracking adds to a swipe. Skipped unless MEASURE_TRACKING=1. The same
 * swiper likes targets with `recs.tracking` on, then off; the medians are printed for the report
 * (owner target: on is within 10% of off). The k6 version is `load/k6/beta-10x.js` with
 * `SIGNALS=0|1`.
 */
describe.skipIf(process.env.MEASURE_TRACKING !== '1')('tracking overhead', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const median = (/** @type {number[]} */ xs) => [...xs].sort((p, q) => p - q)[xs.length >> 1];

  it('prints the median swipe latency with tracking on and off', async () => {
    const swiper = await b.signUp();
    const targets = [];
    for (let i = 0; i < 60; i += 1) targets.push(await b.signUp());
    await b.completeProfile(swiper, { gender: 0 });
    for (const t of targets) await b.completeProfile(t, { gender: 1 });
    const redis = b.app.platform.redis.command;
    /** @param {any[]} list */
    const run = async (list) => {
      const times = [];
      for (const t of list) {
        await redis.sadd(`discovery:served:${swiper.id}`, t.id);
        const start = performance.now();
        const res = await b.call('POST', '/v1/swipes', {
          token: swiper.token,
          body: { swipeId: randomUUID(), targetId: t.publicId, direction: 'like' },
        });
        times.push(performance.now() - start);
        if (res.status !== 200) throw new Error(`swipe ${res.status} ${JSON.stringify(res.body)}`);
      }
      return times;
    };
    const setFlag = async (/** @type {boolean} */ on) => {
      await b.infra.admin`INSERT INTO platform.feature_flags (key, enabled)
        VALUES ('recs.tracking', ${on}) ON CONFLICT (key) DO UPDATE SET enabled = ${on}`;
      await b.app.platform.flags.invalidate();
    };
    await run(targets.slice(0, 5)); // warm-up
    await setFlag(true);
    const on = await run(targets.slice(5, 32));
    await setFlag(false);
    const off = await run(targets.slice(32));
    const result = { onMedianMs: median(on), offMedianMs: median(off), n: [on.length, off.length] };
    process.stdout.write(`TRACKING_OVERHEAD ${JSON.stringify(result)}\n`);
    expect(on.length).toBeGreaterThan(0);
  }, 300_000);
});
