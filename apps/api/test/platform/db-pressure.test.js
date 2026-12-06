// @ts-check
import { describe, expect, it } from 'vitest';
import { createDbPressureGauge } from '../../src/platform/db-pressure.js';
import { createConsumer } from '../../src/platform/events/consume.js';

/** A clock the probe and the sleeps move together. */
function fake() {
  let t = 0;
  let latency = 2;
  const gauge = createDbPressureGauge({
    probe: async () => {
      t += latency;
    },
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    maxDelayMs: 1000,
  });
  return {
    gauge,
    slow: (/** @type {number} */ ms) => {
      latency = ms;
    },
    time: () => t,
  };
}

describe('database pressure (Phase 17 follow-up, ADR 0063)', () => {
  it('is calm when Postgres answers quickly, and a held consumer does not wait', async () => {
    const { gauge } = fake();
    await gauge.sample();
    expect(gauge.underPressure()).toBe(false);
    expect(await gauge.whenCalm()).toBe(0);
  });

  it('starts when probes are slow and ends (with hysteresis) when both are fast again', async () => {
    const { gauge, slow } = fake();
    slow(80);
    await gauge.sample();
    expect(gauge.underPressure()).toBe(true);
    slow(25); // between the two thresholds: stays under pressure
    await gauge.sample();
    expect(gauge.underPressure()).toBe(true);
    slow(2);
    await gauge.sample();
    await gauge.sample();
    expect(gauge.underPressure()).toBe(false);
  });

  it('a held consumer waits at most the maximum delay, then runs: delayed, never dropped', async () => {
    const { gauge, slow, time } = fake();
    slow(80);
    await gauge.sample();
    const started = time();
    const waited = await gauge.whenCalm();
    expect(waited).toBeGreaterThanOrEqual(1000);
    expect(time() - started).toBeLessThan(1200);
    expect(gauge.maxDelaySeconds()).toBeGreaterThanOrEqual(1);
  });

  it('a failing probe is not read as slowness', async () => {
    const gauge = createDbPressureGauge({
      probe: async () => {
        throw new Error('down');
      },
    });
    await gauge.sample();
    expect(gauge.underPressure()).toBe(false);
  });

  it('the consumer still processes the event after being held', async () => {
    /** @type {string[]} */
    const steps = [];
    const consume = createConsumer({
      db: /** @type {any} */ ({
        transaction: async (/** @type {string} */ _m, /** @type {any} */ fn) => {
          steps.push('transaction');
          const tx = async () => [{ inserted: 1 }];
          return fn(tx);
        },
      }),
      consumer: 'test',
      event: /** @type {any} */ ({
        name: 'x.v1',
        envelope: { parse: (/** @type {any} */ d) => d },
      }),
      handler: async () => {
        steps.push('handled');
      },
      beforeRun: async () => {
        steps.push('held');
      },
    });
    await expect(consume({ data: { id: 1, traceId: null, payload: {} } })).resolves.toBe(
      'processed',
    );
    expect(steps).toEqual(['held', 'transaction', 'handled']);
  });
});
