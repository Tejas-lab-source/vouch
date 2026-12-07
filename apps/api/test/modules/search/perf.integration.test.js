// @ts-check
import { writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

const TARGET_MS = 800;
const PEOPLE = 40;
const REQUESTS = 300;
const CONCURRENCY = 4;

/**
 * An in-process latency measurement (k6 is not installed in CI, so `load/k6/search.js` is provided
 * for a real run): real Postgres and Redis, the whole HTTP path, a mix of name-only, name plus
 * filters and filter-only searches, four at a time. The p95 must stay under the 800 ms target.
 * The data set is small (a few dozen people); the database cuts to 300 candidates before any
 * per-person work, so the cost is the same shape at scale. The numbers go to the report.
 */
describe('people search: latency (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;
  /** @type {any[]} */
  const seekers = [];
  /** @type {string[]} */
  const names = [];
  const NAMES = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sneha', 'Tanvi', 'Vivaan'];

  beforeAll(async () => {
    b = await startBackend({
      ...SEARCH_ENV,
      SEARCH_PER_MINUTE: '120',
      SEARCH_PER_DAY: '1000',
    });
    s = searchHelpers(b);
    // One searcher per worker: each stays under the per-minute limit, like real people.
    for (let k = 0; k < CONCURRENCY; k += 1)
      seekers.push(await s.searchUser({ name: `Seeker${k}` }));
    for (let i = 0; i < PEOPLE; i += 1) {
      const name = `${NAMES[i % NAMES.length]}${'abcdefgh'[Math.floor(i / NAMES.length)] ?? ''}`;
      names.push(name);
      const person = await s.searchUser({ name });
      await s.sql`UPDATE profiles.profiles SET course = ${1 + (i % 6)},
          home_state = ${i % 2 === 0 ? 'IN-MH' : 'IN-KA'}, interests = ${[101 + (i % 5), 201, 301]}
        WHERE user_id = ${person.id}`;
    }
  }, 900_000);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it(`p95 of ${REQUESTS} searches at ${CONCURRENCY} at a time is under ${TARGET_MS} ms`, async () => {
    const queries = [
      (/** @type {number} */ i) => ({ name: NAMES[i % NAMES.length] }),
      (/** @type {number} */ i) => ({
        name: (NAMES[i % NAMES.length] ?? '').slice(0, 4),
        course: 1 + (i % 6),
      }),
      (/** @type {number} */ i) => ({ course: 1 + (i % 6), homeState: 'IN-MH' }),
      (/** @type {number} */ i) => ({ homeState: 'IN-KA', interests: String(101 + (i % 5)) }),
      (/** @type {number} */ i) => ({ name: NAMES[i % NAMES.length], page: 2 }),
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
          const query = /** @type {any} */ (queries[i % queries.length])(i);
          const started = performance.now();
          // eslint-disable-next-line security/detect-object-injection -- a worker index, not user input
          const res = await s.search(seekers[worker], query);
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
    await writeFile('/tmp/search-perf.json', JSON.stringify(result));
    expect(failures).toBe(0);
    expect(result.p95).toBeLessThan(TARGET_MS);
  }, 300_000);
});
