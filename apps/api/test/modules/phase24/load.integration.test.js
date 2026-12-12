// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed } from '../../../scripts/seed.js';
import modules from '../../../src/modules/index.js';
import { createPlatform, startRole } from '../../../src/platform/boot.js';
import { loadConfig } from '../../../src/platform/config.js';
import { uuidv7 } from '../../../src/platform/ids.js';
import { createLogger } from '../../../src/platform/logger.js';
import {
  HOOK_TIMEOUT_MS,
  liveSessionId,
  makeKeys,
  startInfra,
  testEnv,
} from '../../platform/helpers.js';

const CONCURRENCY = 20;
const ROUNDS = 15;

/** @param {number[]} values @param {number} q */
const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

/**
 * Phase 24 light load check (the non-negotiable "Discover stays fast"): 20 students at once,
 * each reading the deck, reading and changing discovery settings, and reading the deck again
 * (the version check and cold fallback on the read path), with every Phase 24 flag on. Runs in
 * process against real Postgres and Redis; p95 per route must stay under 800 ms.
 */
describe('Phase 24 light load (flags on)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('../../platform/helpers.js').TestKeys} */
  let keys;
  /** @type {any} */
  let app;
  /** @type {{ id: string }[]} */
  let students;
  /** @type {Map<string, Record<string, string>>} */
  const headers = new Map();

  beforeAll(async () => {
    infra = await startInfra();
    keys = await makeKeys({ kid: 'active-1' });
    await seed(infra.admin);
    students = await infra.admin`SELECT u.id FROM identity.users u
      JOIN profiles.profiles p ON p.user_id = u.id WHERE p.status = 'active'
      ORDER BY u.id LIMIT ${CONCURRENCY}`;
    const config = loadConfig(
      testEnv({
        ROLE: 'all',
        DATABASE_URL: infra.appUrl,
        DATABASE_REPLICA_URL: infra.appUrl,
        REDIS_URL: infra.redisUrl,
        JWT_SIGNING_KEYS: keys.json,
        JWT_ACTIVE_KID: keys.kid,
        DISCOVERY_CLUSTERS_ENABLED: 'true',
        DISCOVERY_COLLEGE_FILTER_ENABLED: 'true',
        ONBOARDING_V2_ENABLED: 'true',
        DISCOVERY_CLUSTER_SWITCH_PER_DAY: '1000',
      }),
    );
    const platform = await createPlatform({ config, logger: createLogger({ level: 'silent' }) });
    app = await startRole({ platform, modules, listen: false });
    for (const s of students) {
      headers.set(s.id, {
        'x-app-version': '1.0.0',
        authorization: `Bearer ${await keys.sign({ sub: s.id, sid: await liveSessionId(infra.admin, s.id) })}`,
      });
    }
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await app?.stop(10_000);
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  it('keeps p95 under 800 ms for the deck and the settings routes', async () => {
    /** @type {Map<string, number[]>} */
    const timings = new Map([
      ['GET /v1/deck', []],
      ['GET /v1/me/discovery-settings', []],
      ['PUT /v1/me/discovery-settings', []],
    ]);
    /** @type {number[]} */
    const failures = [];
    /** @param {string} userId @param {string} method @param {string} url @param {unknown} [payload] */
    const timed = async (userId, method, url, payload) => {
      const started = performance.now();
      const response = await app.http.inject({
        method,
        url,
        headers: { ...headers.get(userId), 'idempotency-key': uuidv7() },
        ...(payload === undefined ? {} : { payload }),
      });
      timings.get(`${method} ${url}`)?.push(performance.now() - started);
      if (response.statusCode >= 500) failures.push(response.statusCode);
    };
    for (let round = 0; round < ROUNDS; round += 1) {
      await Promise.all(
        students.map(async (s, i) => {
          await timed(s.id, 'GET', '/v1/deck');
          await timed(s.id, 'GET', '/v1/me/discovery-settings');
          await timed(s.id, 'PUT', '/v1/me/discovery-settings', {
            collegeFilter: (round + i) % 2 === 0 ? 'my_college' : 'all_colleges',
          });
          await timed(s.id, 'GET', '/v1/deck');
        }),
      );
    }
    const report = Object.fromEntries(
      [...timings].map(([route, values]) => [
        route,
        {
          n: values.length,
          p50: Math.round(quantile(values, 0.5)),
          p95: Math.round(quantile(values, 0.95)),
        },
      ]),
    );
    // The numbers go into the completion report.
    process.stdout.write(`PHASE24_LOAD ${JSON.stringify(report)}\n`);
    expect(failures).toEqual([]);
    for (const { p95 } of Object.values(report)) expect(p95).toBeLessThan(800);
  }, 180_000);
});
