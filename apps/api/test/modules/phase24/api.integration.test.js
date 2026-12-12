// @ts-check
import { getDiscoverySettings, getMyProfile, listDiscoveryClusters } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed } from '../../../scripts/seed.js';
import modules from '../../../src/modules/index.js';
import { createPlatform, startRole } from '../../../src/platform/boot.js';
import { loadConfig } from '../../../src/platform/config.js';
import { uuidv7 } from '../../../src/platform/ids.js';
import { createLogger } from '../../../src/platform/logger.js';
import {
  eventually,
  HOOK_TIMEOUT_MS,
  liveSessionId,
  makeKeys,
  startInfra,
  testEnv,
} from '../../platform/helpers.js';

const H = { 'x-app-version': '1.0.0' };
const SWITCHES_PER_DAY = 3;

/**
 * Phase 24 over HTTP: the discovery settings API (ADRs 0113–0115), profile status and automatic
 * activation (ADRs 0117–0118) and what a pending profile may not do (D6).
 */
describe('Phase 24 API (ROLE=all, flags on by env)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('../../platform/helpers.js').TestKeys} */
  let keys;
  /** @type {any} */
  let app;
  /** @type {any[]} */
  let students;
  let next = 0;
  const student = () => students[next++];
  const K2 = uuidv7();
  const K3 = uuidv7();

  /** @param {string} userId */
  const auth = async (userId) => ({
    ...H,
    authorization: `Bearer ${await keys.sign({ sub: userId, sid: await liveSessionId(infra.admin, userId) })}`,
  });
  /** @param {string} userId @param {string} method @param {string} url @param {unknown} [payload] */
  const call = async (userId, method, url, payload) => {
    const response = await app.http.inject({
      method,
      url,
      headers: { ...(await auth(userId)), 'idempotency-key': uuidv7() },
      ...(payload === undefined ? {} : { payload }),
    });
    return { status: response.statusCode, body: response.json() };
  };

  beforeAll(async () => {
    infra = await startInfra();
    keys = await makeKeys({ kid: 'active-1' });
    await seed(infra.admin);
    students = await infra.admin`SELECT u.id, p.cluster_id, p.college_id FROM identity.users u
      JOIN profiles.profiles p ON p.user_id = u.id WHERE p.status = 'active' ORDER BY u.id LIMIT 40`;
    // A second cluster with 4 active students (selectable: the threshold is 3) and a third
    // with one (low activity).
    await infra.admin`INSERT INTO platform.campus_clusters (id, name, city) VALUES
      (${K2}, 'Busy Elsewhere', 'Elsewhere'), (${K3}, 'Quiet Elsewhere', 'Elsewhere')`;
    const c2 = uuidv7();
    const c3 = uuidv7();
    await infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city) VALUES
      (${c2}, 'Busy College', ARRAY['busy.test'], ${K2}, 'Elsewhere'),
      (${c3}, 'Quiet College', ARRAY['quiet.test'], ${K3}, 'Elsewhere')`;
    const movers = students.splice(-5);
    for (const [i, m] of movers.entries()) {
      await infra.admin`UPDATE profiles.profiles SET cluster_id = ${i < 4 ? K2 : K3},
        college_id = ${i < 4 ? c2 : c3} WHERE user_id = ${m.id}`;
    }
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
        DISCOVERY_CLUSTER_MIN_ACTIVE: '3',
        DISCOVERY_CLUSTER_SWITCH_PER_DAY: String(SWITCHES_PER_DAY),
        GOSSIP_ENABLED: 'true',
        EVENTS_ENABLED: 'true',
      }),
    );
    const platform = await createPlatform({ config, logger: createLogger({ level: 'silent' }) });
    app = await startRole({ platform, modules, listen: false });
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await app?.stop(10_000);
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  describe('cluster list (D4)', () => {
    it('lists home first, marks the quiet cluster, never publishes a count', async () => {
      const s = student();
      const { status, body } = await call(s.id, 'GET', '/v1/discovery/clusters');
      expect(status).toBe(200);
      const parsed = listDiscoveryClusters.response.schema.parse(body);
      expect(parsed.clusters[0]).toMatchObject({
        id: s.cluster_id,
        isHome: true,
        selectable: true,
      });
      expect(parsed.clusters.find((/** @type {any} */ c) => c.id === K2)).toMatchObject({
        lowActivity: false,
        selectable: true,
      });
      expect(parsed.clusters.find((/** @type {any} */ c) => c.id === K3)).toMatchObject({
        lowActivity: true,
        selectable: false,
      });
      // No number anywhere in the answer: counts never leave the server.
      expect(JSON.stringify(body)).not.toMatch(/:\s*\d/);
    });
  });

  describe('switching the discovery cluster (ADR 0113)', () => {
    it('switches, bumps the version, turns "my college" off and says so (autoChanged)', async () => {
      const s = student();
      await call(s.id, 'PUT', '/v1/me/discovery-settings', { collegeFilter: 'my_college' });
      const before = getDiscoverySettings.response.schema.parse(
        (await call(s.id, 'GET', '/v1/me/discovery-settings')).body,
      );
      expect(before.collegeFilter).toBe('my_college');
      const { status, body } = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        clusterId: K2,
      });
      expect(status).toBe(200);
      expect(body).toMatchObject({
        discoveryCluster: { id: K2, isHome: false },
        collegeFilter: 'all_colleges',
        filterAvailable: false,
        autoChanged: ['collegeFilter'],
      });
      expect(body.version).toBeGreaterThan(before.version);
      // The deck built for the old settings is gone, and a refused old build stays refused.
      await eventually(
        async () => (await app.platform.redis.command.exists(`discovery:deck:${s.id}`)) === 0,
      );
      // "My college" is refused away from home; coming home does not turn it back on.
      const refused = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        collegeFilter: 'my_college',
      });
      expect(refused.body.error?.code ?? refused.body.code).toBe('COLLEGE_FILTER_NOT_AVAILABLE');
      const home = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        clusterId: null,
      });
      expect(home.body).toMatchObject({ collegeFilter: 'all_colleges', filterAvailable: true });
    });

    it('a low-activity cluster cannot be chosen', async () => {
      const s = student();
      const { status, body } = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        clusterId: K3,
      });
      expect(status).toBe(409);
      expect(JSON.stringify(body)).toContain('DISCOVERY_CLUSTER_UNAVAILABLE');
    });

    it(`is limited to ${SWITCHES_PER_DAY} switches a day`, async () => {
      const s = student();
      const codes = [];
      for (let i = 0; i < SWITCHES_PER_DAY + 1; i += 1) {
        const r = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
          clusterId: i % 2 === 0 ? K2 : null,
        });
        codes.push(r.status);
      }
      expect(codes.slice(0, SWITCHES_PER_DAY).every((c) => c === 200)).toBe(true);
      expect(codes.at(-1)).toBe(429);
    });

    it('visibility "my college" locks the filter, returns home and refuses switching (D14)', async () => {
      const s = student();
      await call(s.id, 'PUT', '/v1/me/discovery-settings', { clusterId: K2 });
      const { body } = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        collegeVisibility: 'my_college',
      });
      expect(body).toMatchObject({
        collegeVisibility: 'my_college',
        collegeFilter: 'my_college',
        filterLocked: true,
        clusterSwitchAllowed: false,
        discoveryCluster: { isHome: true },
      });
      const refused = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        clusterId: K2,
      });
      expect(refused.status).toBe(409);
      expect(JSON.stringify(refused.body)).toContain('DISCOVERY_FILTER_LOCKED');
    });

    it('the legacy onlyMyCollege write sets both new settings', async () => {
      const s = student();
      const r = await call(s.id, 'PATCH', '/v1/me/profile', { onlyMyCollege: true });
      expect(r.status).toBe(200);
      const [row] = await infra.admin`SELECT college_filter, college_visibility, only_my_college
        FROM profiles.profiles WHERE user_id = ${s.id}`;
      expect(row).toEqual({
        college_filter: 'my_college',
        college_visibility: 'my_college',
        only_my_college: true,
      });
    });

    it('a deleted discovery cluster resets to home with a notice', async () => {
      const s = student();
      const gone = uuidv7();
      await infra.admin`UPDATE profiles.profiles SET discovery_cluster_id = ${gone} WHERE user_id = ${s.id}`;
      const { body } = await call(s.id, 'GET', '/v1/me/discovery-settings');
      expect(body).toMatchObject({ discoveryCluster: { isHome: true }, notice: 'cluster_reset' });
    });

    it('/v1/config carries the home cluster name and the daily limit, never counts', async () => {
      const s = student();
      const { body } = await call(s.id, 'GET', '/v1/config');
      expect(body.discovery).toEqual({
        homeClusterName: expect.any(String),
        clusterSwitchesPerDay: SWITCHES_PER_DAY,
      });
      expect(body.flags['discovery.clusters.v1']).toBe(true);
    });
  });

  describe('pending profiles (D6) and activation (ADR 0118)', () => {
    it('a pending profile may read its profile and settings but not swipe-adjacent surfaces', async () => {
      const s = student();
      await infra.admin`UPDATE profiles.profiles SET status = 'pending' WHERE user_id = ${s.id}`;
      const me = await call(s.id, 'GET', '/v1/me/profile');
      expect(me.status).toBe(200);
      const profile = getMyProfile.response.schema.parse(me.body);
      expect(profile.profileState?.status).toBe('pending');
      expect((await call(s.id, 'GET', '/v1/me/discovery-settings')).status).toBe(200);
      const deck = await call(s.id, 'GET', '/v1/deck');
      expect(JSON.stringify(deck.body)).toContain('PROFILE_INCOMPLETE');
      const switched = await call(s.id, 'PUT', '/v1/me/discovery-settings', {
        clusterId: K2,
      });
      expect(JSON.stringify(switched.body)).toContain('PROFILE_INCOMPLETE');
      const post = await call(s.id, 'POST', '/v1/gossip/posts', {
        postId: uuidv7(),
        nickname: 'x',
        body: 'hello everyone on campus today',
      });
      expect(JSON.stringify(post.body)).toContain('PROFILE_INCOMPLETE');
      const join = await call(s.id, 'POST', `/v1/events/${uuidv7()}/join`, {});
      expect(JSON.stringify(join.body)).toContain('PROFILE_INCOMPLETE');
      // Reading Gossip stays open.
      expect((await call(s.id, 'GET', '/v1/gossip')).status).not.toBe(403);
    });

    it('the first time a profile becomes active it is activated once; onboarding still ends at the summary', async () => {
      const s = student();
      await infra.admin`UPDATE profiles.profiles SET status = 'pending', activated_at = NULL,
        activation_seen_at = NULL, onboarding_completed_at = NULL WHERE user_id = ${s.id}`;
      const first = await call(s.id, 'PATCH', '/v1/me/profile', {
        bio: 'A brand new bio, long enough to count.',
      });
      expect(first.status).toBe(200);
      expect(first.body.profileState).toMatchObject({ status: 'active', showActivation: true });
      await call(s.id, 'PATCH', '/v1/me/profile', {
        bio: 'Another bio edit, also long enough here.',
      });
      const onboarded = async () =>
        (
          await infra.admin`SELECT count(*)::int AS n FROM platform.outbox
            WHERE name = 'profile.onboarded.v1' AND payload->>'userId' = ${s.id}`
        )[0]?.n;
      // Activation alone does not finish onboarding: the summary's required choices still come.
      expect(await onboarded()).toBe(0);
      const mid = await call(s.id, 'GET', '/v1/me/profile');
      expect(mid.body.onboarding?.completedAt ?? null).toBeNull();
      const done = await call(s.id, 'POST', '/v1/me/onboarding/complete');
      expect(done.status).toBe(200);
      expect(await onboarded()).toBe(1);
      const seen = await call(s.id, 'PUT', '/v1/me/profile/activation-seen');
      expect(seen.body).toEqual({ seen: true });
      const after = await call(s.id, 'GET', '/v1/me/profile');
      expect(after.body.profileState.showActivation).toBe(false);
    });

    it('a profile that falls back to pending keeps its matches (D16)', async () => {
      const s = student();
      await infra.admin`UPDATE profiles.profiles SET status = 'pending' WHERE user_id = ${s.id}`;
      const matches = await call(s.id, 'GET', '/v1/matches');
      expect(matches.status).toBe(200);
    });
  });
});
