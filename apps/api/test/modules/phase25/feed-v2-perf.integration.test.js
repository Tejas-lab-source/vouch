// @ts-check
import { writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { GOSSIP_ENV, gossipHelpers } from '../gossip/helpers.js';
import { startBackend } from '../phase10/harness.js';

const TARGET_MS = 300;
const CLUBS = 3;
const POSTS_PER_CLUB = 12;
const REQUESTS = 300;
const CONCURRENCY = 4;
const GUIDELINES = '2026-12-draft';
const DAY = 86_400_000;

/**
 * Feed v2 latency, in process (k6 is not installed in CI; `load/k6/feed.js` is the real run):
 * real Postgres and Redis, the whole HTTP path, the per-viewer cache OFF so every request does
 * the full mix. A mix of For You (first page and the next by cursor), the Clubs, Events and
 * Gossip tabs and the highlights, four at a time. The p95 must stay under 300 ms. The numbers go
 * to the report (`/tmp/feed-v2-perf.json`).
 */
describe('feed v2: latency (Phase 25)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {any[]} */
  const viewers = [];
  /** @type {string | null} */
  let cursor = null;

  beforeAll(async () => {
    b = await startBackend({
      ...GOSSIP_ENV,
      FEED_CACHE_SECONDS: '0',
      CLUB_POSTS_PER_DAY: '40',
      FEED_V2_ENABLED: 'true',
      RATE_LIMIT_USER_MINUTE: '60000',
    });
    const g = gossipHelpers(b);
    const mod = await (await b.createStaff('moderator')).login();
    for (let c = 0; c < CLUBS; c += 1) {
      const poster = await b.signUp();
      const asked = await b.call('POST', '/v1/club-access/requests', {
        token: poster.token,
        body: {
          proposed: { name: `Perf club ${c}`, category: 'tech' },
          roleInClub: 'Secretary',
          clubLink: 'https://www.instagram.com/club',
          coordinatorName: 'Prof. Rao',
          coordinatorEmail: 'rao@college.example.edu',
          guidelinesVersion: GUIDELINES,
          turnstileToken: 'dev',
        },
      });
      expect(asked.status).toBe(201);
      await b.call('POST', `/v1/admin/club-requests/${asked.body.requestId}/decision`, {
        token: mod,
        body: { decision: 'approve', reason: 'Checked.' },
      });
      const mine = await b.call('GET', '/v1/me/club-access', { token: poster.token });
      const clubId = mine.body.grants[0].club.clubId;
      for (let i = 0; i < POSTS_PER_CLUB; i += 1) {
        const body =
          i % 4 === 3
            ? {
                kind: 'event',
                body: `Club ${c} event ${i}`,
                event: {
                  title: `Club ${c} event ${i}`,
                  startsAt: new Date(Date.now() + (i + 1) * DAY).toISOString(),
                },
              }
            : { kind: 'update', body: `Club ${c} update ${i}` };
        const created = await b.call('POST', `/v1/clubs/${clubId}/posts`, {
          token: poster.token,
          body,
        });
        expect(created.status).toBe(201);
        if (created.body.status !== 'published') {
          await b.call('POST', `/v1/admin/posts/${created.body.postId}/decision`, {
            token: mod,
            body: { decision: 'approve', reason: 'Fine.' },
          });
        }
      }
    }
    const author = await g.gossipUser();
    for (let i = 0; i < 6; i += 1) await g.postAndSettle(author, `perf tea number ${i}`);
    for (let k = 0; k < CONCURRENCY; k += 1) {
      const viewer = await b.signUp();
      await b.activateProfile(viewer);
      viewers.push(viewer);
    }
    const first = await b.call('GET', '/v1/feed/v2?limit=15', { token: viewers[0].token });
    expect(first.status).toBe(200);
    cursor = first.body.nextCursor;
    expect(cursor).toBeTruthy();
  }, HOOK_TIMEOUT_MS * 4);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it(`p95 of ${REQUESTS} requests at ${CONCURRENCY} at a time is under ${TARGET_MS} ms`, async () => {
    const paths = [
      () => '/v1/feed/v2?limit=15',
      () => `/v1/feed/v2?limit=15&cursor=${encodeURIComponent(/** @type {string} */ (cursor))}`,
      () => '/v1/feed/v2?tab=clubs&limit=15',
      () => '/v1/feed/v2?tab=events&limit=15',
      () => '/v1/feed/v2?tab=gossip&limit=15',
      () => '/v1/feed/highlights',
    ];
    /** @type {number[]} */
    const times = [];
    /** @type {Map<string, number[]>} */
    const byRoute = new Map();
    let next = 0;
    let failures = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async (_, worker) => {
        while (next < REQUESTS) {
          const i = next;
          next += 1;
          const path = /** @type {() => string} */ (paths.at(i % paths.length))();
          const started = performance.now();
          const res = await b.call('GET', path, { token: viewers.at(worker).token });
          const ms = performance.now() - started;
          times.push(ms);
          const route = path.includes('cursor=')
            ? '/v1/feed/v2 (next page)'
            : path.replace(/[?&]limit=15/, '').replace('/v2&', '/v2?');
          byRoute.set(route, [...(byRoute.get(route) ?? []), ms]);
          if (res.status !== 200) failures += 1;
        }
      }),
    );
    /** @param {number[]} list @param {number} p */
    const at = (list, p) => {
      const sorted = [...list].sort((x, y) => x - y);
      return (
        Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0) * 10) /
        10
      );
    };
    const result = {
      requests: times.length,
      failures,
      p50: at(times, 0.5),
      p95: at(times, 0.95),
      p99: at(times, 0.99),
      max: at(times, 1),
      routes: Object.fromEntries([...byRoute].map(([r, list]) => [r, { p95: at(list, 0.95) }])),
    };
    await writeFile('/tmp/feed-v2-perf.json', JSON.stringify(result, null, 2));
    expect(failures).toBe(0);
    expect(result.p95).toBeLessThan(TARGET_MS);
  }, 300_000);
});
