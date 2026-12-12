// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed } from '../../../scripts/seed.js';
import { moveCollege } from '../../../scripts/college-move.js';
import { createCandidateSource } from '../../../src/modules/discovery/adapters/pg/candidate-source.js';
import { createDeckStore } from '../../../src/modules/discovery/adapters/redis/deck-store.js';
import { createProfilesStores } from '../../../src/modules/profiles/adapters/pg/stores.js';
import { createDatabase } from '../../../src/platform/db.js';
import { uuidv7 } from '../../../src/platform/ids.js';
import { createRedis } from '../../../src/platform/redis.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../../platform/helpers.js';

/**
 * Phase 24 (ADRs 0113–0115): who may be shown to whom, against the real candidate SQL, the
 * read-time check and the Redis deck store. The seed's 2,000 students share one cluster; this
 * test moves a handful of them around.
 */
describe('Phase 24 discovery rules (Postgres + Redis)', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('../../../src/platform/db.js').Database} */
  let db;
  /** @type {import('../../../src/platform/redis.js').RedisClients} */
  let redis;
  let clustersOn = false;
  /** @type {import('../../../src/modules/discovery/ports.js').CandidateSource} */
  let source;
  const today = new Date();
  /** @type {{ id: string, collegeId: string, clusterId: string }} */
  let viewer;
  /** @type {string[]} */
  let pool;
  /** @type {string} */
  let otherCollege;
  const K2 = uuidv7();
  const C3 = uuidv7();

  /** @param {string} id @param {Record<string, unknown>} fields */
  const set = async (id, fields) => {
    await infra.admin`UPDATE profiles.profiles SET ${infra.admin(fields)} WHERE user_id = ${id}`;
  };
  const seen = async () => {
    const v = await source.viewer(viewer.id, today);
    if (!v) throw new Error('viewer missing');
    return new Set((await source.candidates(v, today, 3000)).map((c) => c.userId));
  };
  /** Resets the viewer and the pool to plain settings in the home cluster. */
  const reset = async () => {
    for (const id of [viewer.id, ...pool]) {
      await set(id, {
        college_id: pool.slice(4).includes(id) ? otherCollege : viewer.collegeId,
        college_filter: 'all_colleges',
        college_visibility: 'all_colleges',
        only_my_college: false,
        discovery_cluster_id: null,
        cluster_id: viewer.clusterId,
        status: 'active',
      });
    }
    clustersOn = false;
  };

  beforeAll(async () => {
    infra = await startInfra();
    await seed(infra.admin);
    db = createDatabase({ url: infra.appUrl });
    redis = createRedis({ url: infra.redisUrl });
    source = createCandidateSource({ db, clustersOn: async () => clustersOn });
    const [first] = await infra.admin`SELECT p.user_id AS id, p.college_id, p.cluster_id
      FROM profiles.profiles p WHERE p.status = 'active' ORDER BY p.user_id LIMIT 1`;
    viewer = { id: first.id, collegeId: first.college_id, clusterId: first.cluster_id };
    const v = await source.viewer(viewer.id, today);
    if (!v) throw new Error('viewer missing');
    const all = await source.candidates(v, today, 3000);
    // Four from the viewer's college, four from another one, all mutually eligible today.
    const same = all.filter((c) => c.collegeId === viewer.collegeId).slice(0, 4);
    const other = all.filter((c) => c.collegeId !== viewer.collegeId).slice(0, 4);
    expect(same.length).toBe(4);
    expect(other.length).toBe(4);
    otherCollege = /** @type {string} */ (other[0]?.collegeId);
    for (const c of other) await set(c.userId, { college_id: otherCollege });
    pool = [...same, ...other].map((c) => c.userId);
    await infra.admin`INSERT INTO platform.campus_clusters (id, name, city)
      VALUES (${K2}, 'Phase 24 Elsewhere', 'Elsewhere')`;
    await infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      VALUES (${C3}, 'Elsewhere College', ARRAY['elsewhere.test'], ${K2}, 'Elsewhere')`;
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await redis?.quit();
    await db?.end();
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  const sameIds = () => pool.slice(0, 4);
  const otherIds = () => pool.slice(4);

  describe('college filter × visibility, both sides (ADR 0115)', () => {
    it('everyone on "all colleges" sees everyone in the cluster', async () => {
      await reset();
      const s = await seen();
      for (const id of pool) expect(s.has(id)).toBe(true);
    });

    it('my filter "my college" hides other colleges, keeps mine', async () => {
      await reset();
      await set(viewer.id, { college_filter: 'my_college' });
      const s = await seen();
      for (const id of sameIds()) expect(s.has(id)).toBe(true);
      for (const id of otherIds()) expect(s.has(id)).toBe(false);
    });

    it('their visibility "my college" hides them from other colleges only', async () => {
      await reset();
      for (const id of pool)
        await set(id, { college_visibility: 'my_college', only_my_college: true });
      const s = await seen();
      for (const id of sameIds()) expect(s.has(id)).toBe(true);
      for (const id of otherIds()) expect(s.has(id)).toBe(false);
    });

    it('my visibility "my college" locks my view to my college (D14)', async () => {
      await reset();
      await set(viewer.id, { college_visibility: 'my_college', college_filter: 'all_colleges' });
      const s = await seen();
      for (const id of otherIds()) expect(s.has(id)).toBe(false);
      for (const id of sameIds()) expect(s.has(id)).toBe(true);
    });

    it('the read-time check applies the same rule (a deck built earlier cannot leak)', async () => {
      await reset();
      await set(otherIds()[0] ?? '', { college_visibility: 'my_college' });
      const check = await source.readCheck(viewer.id, pool, today);
      expect(check.allowed.has(otherIds()[0] ?? '')).toBe(false);
      expect(check.allowed.has(otherIds()[1] ?? '')).toBe(true);
    });

    it('pending and hidden profiles are never candidates', async () => {
      await reset();
      await set(sameIds()[0] ?? '', { status: 'pending' });
      await set(sameIds()[1] ?? '', { status: 'hidden', hidden_reasons: ['report'] });
      const s = await seen();
      expect(s.has(sameIds()[0] ?? '')).toBe(false);
      expect(s.has(sameIds()[1] ?? '')).toBe(false);
      const check = await source.readCheck(viewer.id, sameIds(), today);
      expect(check.allowed.has(sameIds()[0] ?? '')).toBe(false);
      expect(check.allowed.has(sameIds()[1] ?? '')).toBe(false);
      await set(sameIds()[1] ?? '', { hidden_reasons: [] });
    });
  });

  describe('home and discovery cluster, two-way visiting (ADR 0113)', () => {
    /** Moves the "other" four to the second cluster (their home). */
    const moveOthersAway = async () => {
      for (const id of otherIds()) await set(id, { cluster_id: K2, college_id: C3 });
    };

    it('people at home elsewhere are not shown; visiting their cluster shows them', async () => {
      await reset();
      await moveOthersAway();
      clustersOn = true;
      let s = await seen();
      for (const id of otherIds()) expect(s.has(id)).toBe(false);
      await set(viewer.id, { discovery_cluster_id: K2 });
      s = await seen();
      for (const id of otherIds()) expect(s.has(id)).toBe(true);
      // Visiting: the people of my home cluster (not visiting K2) are not in K2.
      for (const id of sameIds()) expect(s.has(id)).toBe(false);
    });

    it('two-way: a visitor from elsewhere is shown at home, marked as a visitor', async () => {
      await reset();
      await moveOthersAway();
      clustersOn = true;
      const visitor = otherIds()[0] ?? '';
      await set(visitor, { discovery_cluster_id: viewer.clusterId });
      const s = await seen();
      expect(s.has(visitor)).toBe(true);
      expect(s.has(otherIds()[1] ?? '')).toBe(false);
      const check = await source.readCheck(viewer.id, [visitor, ...sameIds()], today);
      expect(check.allowed.has(visitor)).toBe(true);
      expect(check.visitors?.has(visitor)).toBe(true);
      expect(check.visitors?.has(sameIds()[0] ?? '')).toBe(false);
    });

    it('the kill switch: with the flag off nobody visits, and decks fall back home', async () => {
      await reset();
      await moveOthersAway();
      await set(viewer.id, { discovery_cluster_id: K2 });
      await set(otherIds()[0] ?? '', { discovery_cluster_id: viewer.clusterId });
      clustersOn = false;
      const s = await seen();
      for (const id of sameIds()) expect(s.has(id)).toBe(true);
      for (const id of otherIds()) expect(s.has(id)).toBe(false);
      const check = await source.readCheck(viewer.id, otherIds(), today);
      expect(check.allowed.size).toBe(0);
    });

    it('a visitor’s own visibility still applies away from home', async () => {
      await reset();
      await moveOthersAway();
      clustersOn = true;
      await set(viewer.id, { discovery_cluster_id: K2 });
      await set(otherIds()[0] ?? '', { college_visibility: 'my_college' });
      const s = await seen();
      expect(s.has(otherIds()[0] ?? '')).toBe(false);
      expect(s.has(otherIds()[1] ?? '')).toBe(true);
    });

    it('the read check follows the CURRENT cluster: switching away drops the old deck’s people', async () => {
      await reset();
      clustersOn = true;
      await set(viewer.id, { discovery_cluster_id: K2 });
      const check = await source.readCheck(viewer.id, sameIds(), today);
      expect(check.allowed.size).toBe(0);
    });

    it('D15: a college moved to another cluster takes its students along', async () => {
      await reset();
      await moveOthersAway();
      await set(otherIds()[0] ?? '', { discovery_cluster_id: viewer.clusterId });
      const result = await moveCollege({
        sql: infra.admin,
        newId: uuidv7,
        collegeId: C3,
        cluster: 'Phase 24 Moved',
        city: 'Elsewhere',
      });
      expect(result).toMatchObject({ previous: K2, created: true });
      // What the profiles.collegeClusters job does, through the module's own role and stores.
      const moved = await db.transaction('profiles', async (tx) => {
        const stores = createProfilesStores(tx);
        const moves = await stores.clusters.collegeMoves();
        expect(moves).toEqual([{ collegeId: C3, clusterId: result.clusterId }]);
        return stores.profiles.syncCollegeCluster(C3, result.clusterId, new Date());
      });
      expect(moved.map((m) => m.userId).sort()).toEqual([...otherIds()].sort());
      const rows =
        await infra.admin`SELECT cluster_id, discovery_cluster_id, discovery_settings_version
        FROM profiles.profiles WHERE user_id IN ${infra.admin(otherIds())}`;
      for (const row of rows) {
        expect(row.cluster_id).toBe(result.clusterId);
        expect(row.discovery_settings_version).toBeGreaterThan(0);
      }
      // A second run finds nothing to do (idempotent).
      const again = await db.read('profiles', (tx) =>
        createProfilesStores(tx).clusters.collegeMoves(),
      );
      expect(again).toEqual([]);
    });
  });

  describe('stale decks (ADR 0114)', () => {
    it('a build for an older settings version is refused; the newer one is written', async () => {
      const decks = createDeckStore({ redis: redis.command });
      const uid = uuidv7();
      expect(await decks.write(uid, ['a', 'b'], { version: 1 })).toBe(true);
      await decks.invalidate(uid, 2);
      expect(await decks.popWithVersion(uid, 2)).toBeNull();
      expect(await decks.write(uid, ['old'], { version: 1 })).toBe(false);
      expect(await decks.write(uid, ['new1', 'new2'], { version: 2 })).toBe(true);
      expect(await decks.popWithVersion(uid, 1)).toEqual({ ids: ['new1'], version: 2 });
    });

    it('concurrent switches: whatever the order, only the latest version survives', async () => {
      const decks = createDeckStore({ redis: redis.command });
      const uid = uuidv7();
      // Three switches in a row, and the three builds finishing in a random order.
      for (let round = 0; round < 20; round += 1) {
        await decks.invalidate(uid, round * 3 + 3);
        const versions = [round * 3 + 1, round * 3 + 2, round * 3 + 3].sort(
          () => Math.random() - 0.5,
        );
        const written = await Promise.all(
          versions.map((v) => decks.write(uid, [`v${v}`], { version: v })),
        );
        expect(written.filter(Boolean)).toHaveLength(1);
        const deck = await decks.popWithVersion(uid, 1);
        expect(deck?.version).toBe(round * 3 + 3);
      }
    });

    it('a deck written without a version (older worker) reads as version 0', async () => {
      const decks = createDeckStore({ redis: redis.command });
      const uid = uuidv7();
      await decks.write(uid, ['x']);
      expect(await decks.popWithVersion(uid, 1)).toEqual({ ids: ['x'], version: 0 });
    });

    it('the settings version is read from Postgres by the viewer and the read check', async () => {
      await reset();
      await set(viewer.id, { discovery_settings_version: 5 });
      const v = await source.viewer(viewer.id, today);
      expect(v?.settingsVersion).toBe(5);
      const check = await source.readCheck(viewer.id, sameIds(), today);
      expect(check.version).toBe(5);
    });
  });
});
