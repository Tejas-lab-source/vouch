// @ts-check
import { writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { EVENTS_ENV, eventsHelpers } from './helpers.js';

const TARGET_MS = 500;
const EVENTS = 40;
const REQUESTS = 300;
const CONCURRENCY = 4;

/**
 * An in-process latency measurement (k6 is not installed in CI, so `load/k6/events.js` is provided
 * for a real run): real Postgres and Redis, the whole HTTP path, a mix of the Events tab list with
 * filters, event details and "My events", four at a time. The p95 must stay under 500 ms. The
 * numbers go to the report (`/tmp/events-perf.json`).
 */
describe('events: latency (Phase 23)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let e;
  /** @type {any[]} */
  const viewers = [];
  /** @type {string[]} */
  const ids = [];

  beforeAll(async () => {
    b = await startBackend({ ...EVENTS_ENV, RATE_LIMIT_USER_MINUTE: '60000' });
    e = eventsHelpers(b);
    const host = await e.host({ name: 'Perf host' }, { categories: ['chai_meetup', 'badminton'] });
    for (let i = 0; i < EVENTS; i += 1) {
      const live = await e.liveEvent(host, {
        title: `Perf event ${i}`,
        category: i % 2 === 0 ? 'chai_meetup' : 'badminton',
        cost:
          i % 3 === 0 ? { kind: 'at_venue', amountInr: 100 } : { kind: 'free', amountInr: null },
      });
      ids.push(live);
    }
    for (let k = 0; k < CONCURRENCY; k += 1) viewers.push(await e.person({ name: `Viewer${k}` }));
  }, 900_000);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it(`p95 of ${REQUESTS} requests at ${CONCURRENCY} at a time is under ${TARGET_MS} ms`, async () => {
    const paths = [
      () => '/v1/events',
      () => '/v1/events?category=badminton',
      () => '/v1/events?cost=free&section=later',
      (/** @type {number} */ i) => `/v1/events/${ids[i % ids.length]}`,
      () => '/v1/events/mine?role=going',
    ];
    /** @type {number[]} */
    const times = [];
    let next = 0;
    let failures = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async (_, worker) => {
        while (next < REQUESTS) {
          const i = next;
          next += 1;
          const path = /** @type {(n: number) => string} */ (paths[i % paths.length])(i);
          const started = performance.now();
          // eslint-disable-next-line security/detect-object-injection -- a worker index, not user input
          const res = await b.call('GET', path, { token: viewers[worker].token });
          times.push(performance.now() - started);
          if (res.status !== 200) failures += 1;
        }
      }),
    );
    times.sort((x, y) => x - y);
    const at = (/** @type {number} */ p) =>
      times[Math.min(times.length - 1, Math.floor(times.length * p))] ?? 0;
    const result = {
      requests: times.length,
      failures,
      p50: Math.round(at(0.5) * 10) / 10,
      p95: Math.round(at(0.95) * 10) / 10,
      p99: Math.round(at(0.99) * 10) / 10,
      max: Math.round((times.at(-1) ?? 0) * 10) / 10,
    };
    await writeFile('/tmp/events-perf.json', JSON.stringify(result));
    expect(failures).toBe(0);
    expect(result.p95).toBeLessThan(TARGET_MS);
  }, 300_000);
});
