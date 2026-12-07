// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

/**
 * Limits and abuse detection (Phase 21, ADR 0092): the per-minute and like limits, the four
 * patterns, the admin queue, the audited detail view and the automatic restriction. The person
 * is told nothing but generic messages.
 */
describe('people search: limits and abuse (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;
  /** @type {string} */
  let admin;
  const sql = () => b.infra.admin;
  let n = 0;
  const uniq = () => {
    const letters = 'bcdfghjklmnpqrstvxz';
    const vowels = 'aeiou';
    let out = '';
    for (let k = 0; k < 4; k += 1) {
      out += letters[Math.floor(Math.random() * letters.length)];
      out += vowels[Math.floor(Math.random() * vowels.length)];
    }
    n += 1;
    return `${out}${letters[n % letters.length]}`;
  };
  /** @param {string} userId */
  const kinds = async (userId) =>
    (await sql()`SELECT kind FROM search.anomalies WHERE user_id = ${userId} ORDER BY kind`).map(
      (r) => r.kind,
    );

  beforeAll(async () => {
    b = await startBackend({
      ...SEARCH_ENV,
      SEARCH_PER_MINUTE: '5',
      SEARCH_LIKES_PER_DAY: '2',
      SEARCH_ANOMALY_SAME_TARGET: '3',
      SEARCH_ANOMALY_BLOCKER_HITS: '2',
      SEARCH_ANOMALY_VARIANTS: '4',
      SEARCH_ANOMALY_LIMIT_HITS: '2',
      SEARCH_ANOMALY_RESTRICT_COUNT: '3',
    });
    s = searchHelpers(b);
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('the per-minute limit answers RATE_LIMITED with a generic message, and repeated hits are flagged', async () => {
    const me = await s.searchUser({ name: uniq() });
    for (let i = 0; i < 5; i += 1) {
      expect((await s.search(me, { name: `qa${i}x` })).status).toBe(200);
    }
    const limited = await s.search(me, { name: 'qaaaa' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(JSON.stringify(limited.body)).not.toMatch(/anomal|abuse|suspic|stalk/i);
    await s.search(me, { name: 'qbbbb' });
    expect(await kinds(me.id)).toContain('limit_hits');
  });

  it('the daily like cap drops the extra likes silently with the same answer', async () => {
    const me = await s.searchUser({ name: uniq() });
    const targets = [];
    for (let i = 0; i < 3; i += 1) targets.push(await s.searchUser({ name: uniq() }));
    // Find each by name so they are all "shown".
    const names = [];
    for (const t of targets) {
      const [row] = await sql()`SELECT name FROM profiles.profiles WHERE user_id = ${t.id}`;
      names.push(row?.name);
    }
    for (const nm of names) await s.search(me, { name: nm });
    const answers = [];
    for (const t of targets) answers.push((await s.like(me, t.publicId)).body);
    expect(answers).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    const [{ n: liked }] =
      await sql()`SELECT count(*)::int AS n FROM matching.swipes WHERE swiper_id = ${me.id} AND source = 'search'`;
    expect(liked).toBe(2);
  });

  it('repeated narrow searches that land on the same person are flagged (same_target)', async () => {
    const t = await s.searchUser({ name: uniq() });
    const [{ name }] = await sql()`SELECT name FROM profiles.profiles WHERE user_id = ${t.id}`;
    const me = await s.searchUser({ name: uniq() });
    for (let i = 0; i < 3; i += 1)
      await s.search(me, { name: name.slice(0, 5 + (i % 2)) + (i > 1 ? '' : '') });
    expect(await kinds(me.id)).toContain('same_target');
  });

  it('searching someone who blocked or passed you is flagged (blocked_or_passed), and looks like "no results"', async () => {
    const blocker = await s.searchUser({ name: uniq() });
    const [{ name }] =
      await sql()`SELECT name FROM profiles.profiles WHERE user_id = ${blocker.id}`;
    const me = await s.searchUser({ name: uniq() });
    await b.call('POST', '/v1/blocks', { token: blocker.token, body: { targetId: me.publicId } });
    const first = await s.search(me, { name });
    expect(first.body.results).toEqual([]);
    await s.search(me, { name: name.slice(0, 6) });
    expect(await kinds(me.id)).toContain('blocked_or_passed');
  });

  it('a burst of different narrow queries is flagged (variant_burst)', async () => {
    const me = await s.searchUser({ name: uniq() });
    for (const q of ['aaab', 'bbbc', 'cccd', 'ddde']) await s.search(me, { name: q });
    expect(await kinds(me.id)).toContain('variant_burst');
  });

  it('three kinds in a week restrict Search for the person, silently and generically', async () => {
    const blocker = await s.searchUser({ name: uniq() });
    const [{ name }] =
      await sql()`SELECT name FROM profiles.profiles WHERE user_id = ${blocker.id}`;
    const me = await s.searchUser({ name: uniq() });
    await b.call('POST', '/v1/blocks', { token: blocker.token, body: { targetId: me.publicId } });
    for (let i = 0; i < 2; i += 1) await s.search(me, { name: name.slice(0, 5 + i) });
    for (const q of ['aaab', 'bbbc', 'cccd', 'ddde'])
      await s.search(me, { name: q }).catch(() => {});
    // The per-minute limit hits twice more: limit_hits is the third kind.
    for (let i = 0; i < 3; i += 1) await s.search(me, { name: `zz${i}zz` });
    await eventually(async () => {
      const res = await s.search(me, { name: 'abc' });
      return res.status === 403 && res.body.error.code === 'FEATURE_RESTRICTED' ? res : null;
    }, 30_000);
    const [row] =
      await sql()`SELECT feature, source, trigger, review FROM safety.feature_restrictions WHERE user_id = ${me.id}`;
    expect(row).toMatchObject({
      feature: 'search',
      source: 'auto',
      trigger: 'anomaly',
      review: 'pending',
    });
    const settings = await b.call('GET', '/v1/me/search-settings', { token: me.token });
    expect(JSON.stringify(settings.body)).not.toMatch(/restrict|anomal/i);
  });

  it('the admin queue lists patterns without any query; the detail view is audited and logged', async () => {
    const me = await s.searchUser({ name: uniq() });
    for (const q of ['kelo', 'mivu', 'poda', 'rusi']) await s.search(me, { name: q });
    const list = await b.call('GET', '/v1/admin/search/anomalies?status=open', { token: admin });
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const row = list.body.items.find((/** @type {any} */ r) => r.userId === me.publicId);
    expect(row).toMatchObject({ kind: 'variant_burst', status: 'open' });
    expect(JSON.stringify(list.body)).not.toMatch(/kelo|mivu|poda|rusi/);
    const detail = await b.call('GET', `/v1/admin/search/anomalies/${row.id}`, { token: admin });
    expect(detail.status).toBe(200);
    expect(detail.body.activity.length).toBeGreaterThan(0);
    expect(JSON.stringify(detail.body)).not.toMatch(/kelo|mivu|poda|rusi/);
    await eventually(async () => {
      const [a] =
        await sql()`SELECT count(*)::int AS n FROM admin.audit_log WHERE action = 'search.anomaly_viewed' AND target_id = ${row.id}`;
      return a?.n === 1 ? true : null;
    }, 20_000);
    const [pii] =
      await sql()`SELECT count(*)::int AS n FROM platform.pii_access_log WHERE subject_id = ${me.id} AND purpose = 'search_review'`;
    expect(pii?.n).toBe(1);
    const reviewed = await b.call('POST', `/v1/admin/search/anomalies/${row.id}/review`, {
      token: admin,
      body: { note: 'looked fine' },
    });
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.status).toBe('reviewed');
    const lookup = await b.call('GET', `/v1/admin/users/${me.publicId}`, { token: admin });
    expect(lookup.status).toBe(200);
    expect(['nobody', 'my_college', 'all_colleges']).toContain(lookup.body.searchDiscoverability);
    const unknown = await b.call(
      'GET',
      '/v1/admin/search/anomalies/0196b2a0-0000-7000-8000-00000000dead',
      {
        token: admin,
      },
    );
    expect(unknown.status).toBe(404);
  });

  it('non-staff cannot reach the admin queue', async () => {
    const me = await s.searchUser({ name: uniq() });
    const res = await b.call('GET', '/v1/admin/search/anomalies', { token: me.token });
    expect([401, 403]).toContain(res.status);
  });
});
