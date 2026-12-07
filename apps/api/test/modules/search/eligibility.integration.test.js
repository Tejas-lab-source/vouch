// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, startBackend } from '../phase10/harness.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

const OTHER_COLLEGE = '0196b2a0-0000-7000-8000-00000000c0de';

/**
 * The eligibility matrix (Phase 21, ADR 0088): a person appears in a search only when every rule
 * holds. Each case makes a fresh target, flips exactly one thing, and asks "does the searcher
 * find them by name?". Nothing here says why a person is missing: the answer is the same.
 */
describe('people search: eligibility matrix (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;
  /** @type {any} */
  let me;
  let n = 0;
  const sql = () => b.infra.admin;

  /** A fresh, findable name per case so cases never see each other. */
  const nameOf = () =>
    `Tara${'abcdefghijklmnopqrstuvwxyz'[n % 26]}${'xyzqwv'[Math.floor(n / 26) % 6]}ni`;
  const flag = async (/** @type {string} */ key, /** @type {boolean} */ on) => {
    await sql()`INSERT INTO platform.feature_flags (key, enabled, rules) VALUES (${key}, ${on}, '[]')
      ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    await b.app.platform.flags.invalidate();
  };
  /** @param {Parameters<typeof s.searchUser>[0]} [opts] */
  async function target(opts = {}) {
    n += 1;
    const name = nameOf();
    const t = await s.searchUser({ name, ...opts });
    return { ...t, name };
  }
  /** Whether `me` finds the target by (the start of) the name. @param {{ name: string, publicId: string }} t */
  async function findsIt(t, searcher = me) {
    return (await s.found(searcher, { name: t.name.slice(0, 5) })).includes(t.publicId);
  }
  /** @param {string} id @param {string} collegeId */
  async function moveCollege(id, collegeId) {
    await sql()`UPDATE identity.users SET college_id = ${collegeId} WHERE id = ${id}`;
    await sql()`UPDATE profiles.profiles SET college_id = ${collegeId} WHERE user_id = ${id}`;
  }

  beforeAll(async () => {
    b = await startBackend(SEARCH_ENV);
    s = searchHelpers(b);
    await sql()`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      VALUES (${OTHER_COLLEGE}, 'Eastfield College', ${['eastfield.test']}, ${CLUSTER}, 'Pune')`;
    me = await s.searchUser({ name: 'Seeker', discoverability: 'my_college' });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  describe('discoverability', () => {
    it('my_college: found by a classmate', async () => {
      expect(await findsIt(await target({ discoverability: 'my_college' }))).toBe(true);
    });
    it('nobody: never found', async () => {
      expect(await findsIt(await target({ discoverability: 'nobody' }))).toBe(false);
    });
    it('not chosen yet: never found (opt-in)', async () => {
      expect(await findsIt(await target({ discoverability: null }))).toBe(false);
    });
    it('changing the choice takes effect at once, both ways', async () => {
      const t = await target({ discoverability: 'my_college' });
      expect(await findsIt(t)).toBe(true);
      await s.choose(t, 'nobody');
      expect(await findsIt(t)).toBe(false);
      await s.choose(t, 'my_college');
      expect(await findsIt(t)).toBe(true);
    });
  });

  describe('college and cross_college', () => {
    for (const choice of /** @type {const} */ (['my_college', 'all_colleges'])) {
      it(`another college, cross_college OFF, target ${choice}: not found`, async () => {
        await flag('search.cross_college', false);
        const t = await target({ discoverability: choice });
        await moveCollege(t.id, OTHER_COLLEGE);
        expect(await findsIt(t)).toBe(false);
      });
    }
    it('another college, cross_college ON, target my_college: not found', async () => {
      await flag('search.cross_college', true);
      try {
        const t = await target({ discoverability: 'my_college' });
        await moveCollege(t.id, OTHER_COLLEGE);
        expect(await findsIt(t)).toBe(false);
      } finally {
        await flag('search.cross_college', false);
      }
    });
    it('another college, cross_college ON, target all_colleges: found, and the filter offers it', async () => {
      await flag('search.cross_college', true);
      try {
        const t = await target({ discoverability: 'all_colleges' });
        await moveCollege(t.id, OTHER_COLLEGE);
        expect(await findsIt(t)).toBe(true);
        const filters = await b.call('GET', '/v1/search/filters', { token: me.token });
        expect(filters.body.crossCollege).toBe(true);
        expect(filters.body.colleges.map((/** @type {any} */ c) => c.id)).toContain(OTHER_COLLEGE);
      } finally {
        await flag('search.cross_college', false);
      }
      // Switched off again: gone at once, and the filter offers only the own college.
      const gone = await target({ discoverability: 'all_colleges' });
      await moveCollege(gone.id, OTHER_COLLEGE);
      expect(await findsIt(gone)).toBe(false);
      const filters = await b.call('GET', '/v1/search/filters', { token: me.token });
      expect(filters.body.crossCollege).toBe(false);
      expect(filters.body.colleges.map((/** @type {any} */ c) => c.id)).toEqual([
        filters.body.colleges[0].id,
      ]);
    });
    it('a searcher in another college only finds people of their own while cross_college is OFF', async () => {
      const other = await s.searchUser({ name: 'Elsewhere', discoverability: 'my_college' });
      await moveCollege(other.id, OTHER_COLLEGE);
      const t = await target({ discoverability: 'all_colleges' });
      expect(await findsIt(t, other)).toBe(false);
    });
  });

  describe('blocks and passes', () => {
    it('the searcher blocked them: not found', async () => {
      const t = await target();
      const res = await b.call('POST', '/v1/blocks', {
        token: me.token,
        body: { targetId: t.publicId },
      });
      expect(res.status).toBe(200);
      expect(await findsIt(t)).toBe(false);
    });
    it('they blocked the searcher: not found', async () => {
      const t = await target();
      const res = await b.call('POST', '/v1/blocks', {
        token: t.token,
        body: { targetId: me.publicId },
      });
      expect(res.status).toBe(200);
      expect(await findsIt(t)).toBe(false);
    });
    it('they passed the searcher: not found', async () => {
      const t = await target();
      await sql()`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
        VALUES (${t.id}, ${me.id}, 0, now(), 'deck')`;
      expect(await findsIt(t)).toBe(false);
    });
    it('the searcher passed them: still found (a changed mind is allowed)', async () => {
      const t = await target();
      await sql()`INSERT INTO matching.swipes (swiper_id, target_id, direction, created_at, source)
        VALUES (${me.id}, ${t.id}, 0, now(), 'deck')`;
      expect(await findsIt(t)).toBe(true);
    });
  });

  describe('preferences and dealbreakers', () => {
    it('their preference excludes the searcher: not found', async () => {
      // `me` is gender 0; the target only wants gender 1.
      const t = await target({ interestedIn: [1] });
      expect(await findsIt(t)).toBe(false);
    });
    it('the searcher preference excludes them: not found', async () => {
      const picky = await s.searchUser({ name: 'Picky', interestedIn: [1] });
      const t = await target({ gender: 0 });
      expect(await findsIt(t, picky)).toBe(false);
    });
    it('mutual preferences: found', async () => {
      const t = await target({ gender: 1, interestedIn: [0] });
      const picky = await s.searchUser({ name: 'Matchy', gender: 0, interestedIn: [1] });
      expect(await findsIt(t, picky)).toBe(true);
    });
  });

  describe('account state', () => {
    it('banned: not found', async () => {
      const t = await target();
      await sql()`INSERT INTO safety.bans (id, user_id, reason, created_by)
        VALUES (${randomUUID()}, ${t.id}, 'test', ${randomUUID()})`;
      expect(await findsIt(t)).toBe(false);
    });
    it('account not active: not found', async () => {
      const t = await target();
      await sql()`UPDATE identity.users SET status = 'pending_review' WHERE id = ${t.id}`;
      expect(await findsIt(t)).toBe(false);
    });
    it('deleted: not found', async () => {
      const t = await target();
      await sql()`UPDATE identity.users SET status = 'deleted', deleted_at = now() WHERE id = ${t.id}`;
      expect(await findsIt(t)).toBe(false);
    });
    it('hidden profile: not found', async () => {
      const t = await target();
      await sql()`UPDATE profiles.profiles SET status = 'hidden' WHERE user_id = ${t.id}`;
      expect(await findsIt(t)).toBe(false);
    });
    it('incomplete (pending) profile: not found', async () => {
      const t = await target();
      await sql()`UPDATE profiles.profiles SET status = 'pending' WHERE user_id = ${t.id}`;
      expect(await findsIt(t)).toBe(false);
    });
    it('restricted from Search: not found', async () => {
      const t = await target();
      await sql()`INSERT INTO safety.feature_restrictions (id, user_id, feature, source, trigger, reason, created_by)
        VALUES (${randomUUID()}, ${t.id}, 'search', 'admin', 'admin', 'test', ${randomUUID()})`;
      expect(await findsIt(t)).toBe(false);
    });
    it('a restriction on Radar or Gossip does not hide them from Search', async () => {
      const t = await target();
      await sql()`INSERT INTO safety.feature_restrictions (id, user_id, feature, source, trigger, reason, created_by)
        VALUES (${randomUUID()}, ${t.id}, 'radar', 'admin', 'admin', 'test', ${randomUUID()})`;
      expect(await findsIt(t)).toBe(true);
    });
  });

  describe('the searcher', () => {
    it('a restricted searcher gets the generic FEATURE_RESTRICTED refusal', async () => {
      const r = await s.searchUser({ name: 'Restricted' });
      await sql()`INSERT INTO safety.feature_restrictions (id, user_id, feature, source, trigger, reason, created_by)
        VALUES (${randomUUID()}, ${r.id}, 'search', 'auto', 'anomaly', 'private reason', ${randomUUID()})`;
      const res = await s.search(r, { name: 'Tara' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FEATURE_RESTRICTED');
      expect(JSON.stringify(res.body)).not.toMatch(/private reason|anomaly|auto/);
      expect((await s.like(r, me.publicId)).body.error.code).toBe('FEATURE_RESTRICTED');
    });
    it('a banned or suspended searcher is refused', async () => {
      const r = await s.searchUser({ name: 'Suspended' });
      await sql()`UPDATE identity.users SET status = 'pending_review' WHERE id = ${r.id}`;
      const res = await s.search(r, { name: 'Tara' });
      expect(res.status).toBeGreaterThanOrEqual(400);
    });
    it('Search off (the flag): FEATURE_DISABLED for every endpoint', async () => {
      await flag('search.v1', false);
      try {
        expect((await s.search(me, { name: 'Tara' })).body.error.code).toBe('FEATURE_DISABLED');
        expect((await s.like(me, me.publicId)).body.error.code).toBe('FEATURE_DISABLED');
        expect(
          (await b.call('GET', '/v1/search/filters', { token: me.token })).body.error.code,
        ).toBe('FEATURE_DISABLED');
        const settings = await b.call('GET', '/v1/me/search-settings', { token: me.token });
        expect(settings.body.enabled).toBe(false);
      } finally {
        await flag('search.v1', true);
      }
    });
  });
});
