// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { GOSSIP_ENV, gossipHelpers } from './helpers.js';

/**
 * The admin forms' endpoints (Phase 19 follow-up): editing a blocklist term as a new version, the
 * college list for the per-college nickname switch, and the beta corpus export. Every change is
 * audited; the export never carries an author, an id or an exact time.
 */
describe('gossip admin forms and corpus export', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;

  beforeAll(async () => {
    b = await startBackend({ ...GOSSIP_ENV, GOSSIP_MODERATION_ATTEMPTS: '1' });
    g = gossipHelpers(b);
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {string} token @param {string} path @param {any} [body] @param {string} [method] */
  const call = (token, path, body, method = 'POST') => b.call(method, path, { token, body });
  /** @param {string} action @param {string} targetId */
  const audited = async (action, targetId) => {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const rows = await b.auditRows();
      if (rows.some((a) => a.action === action && a.target_id === targetId)) return true;
      if (Date.now() > deadline) return false;
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  describe('editing a blocklist term', () => {
    it('is a new version: the old row ends, the new one starts, and it is audited', async () => {
      const first = b.app.platform.newId();
      const added = await call(admin, '/v1/admin/gossip/blocklist', {
        id: first,
        term: 'flarnixx',
        severity: 'block',
        category: 'harassment',
        lang: 'en',
      });
      expect(added.status, JSON.stringify(added.body)).toBe(200);
      const next = b.app.platform.newId();
      const edited = await call(
        admin,
        `/v1/admin/gossip/blocklist/${first}`,
        {
          id: next,
          term: 'quibblex',
          severity: 'hold',
          category: 'harassment',
          lang: 'en',
          wholeWord: true,
        },
        'PUT',
      );
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      expect(edited.body).toMatchObject({ id: next, term: 'quibblex', severity: 'hold' });
      expect(edited.body.addedVersion).toBeGreaterThan(added.body.addedVersion);
      const rows = await b.infra
        .admin`SELECT id, active, added_version, removed_version FROM gossip.blocklist_terms WHERE id IN (${first}, ${next})`;
      const oldRow = rows.find((r) => r.id === first);
      const newRow = rows.find((r) => r.id === next);
      expect(oldRow).toMatchObject({ active: false, removed_version: edited.body.addedVersion });
      expect(newRow).toMatchObject({ active: true, added_version: edited.body.addedVersion });
      expect(await audited('gossip.blocklist_update', next)).toBe(true);
      // The old word no longer blocks; the new one holds.
      const user = await g.gossipUser();
      const old = await g.postAndSettle(user, 'we saw flarnixx near the canteen today');
      expect(old.row.status).toBe('live');
      const fresh = await g.postAndSettle(user, 'we saw quibblex near the canteen today');
      expect(fresh.row.status).toBe('held');
    });

    it('is admin-only, refuses unknown, removed and clashing terms, and changes nothing then', async () => {
      const a = b.app.platform.newId();
      const c = b.app.platform.newId();
      for (const [id, term] of [
        [a, 'plorvex'],
        [c, 'snarbly'],
      ]) {
        const res = await call(admin, '/v1/admin/gossip/blocklist', {
          id,
          term,
          severity: 'hold',
          category: 'drugs',
        });
        expect(res.status).toBe(200);
      }
      const body = (/** @type {string} */ term) => ({
        id: b.app.platform.newId(),
        term,
        severity: 'hold',
        category: 'drugs',
        lang: 'any',
        wholeWord: false,
      });
      expect(
        (await call(mod, `/v1/admin/gossip/blocklist/${a}`, body('plorvex2'), 'PUT')).status,
      ).toBe(403);
      expect(
        (
          await call(
            admin,
            `/v1/admin/gossip/blocklist/${b.app.platform.newId()}`,
            body('x1x'),
            'PUT',
          )
        ).status,
      ).toBe(404);
      expect((await call(admin, `/v1/admin/gossip/blocklist/${a}`, body('x'), 'PUT')).status).toBe(
        400,
      );
      const before = (await b.infra.admin`SELECT version FROM gossip.blocklist_state`)[0].version;
      const clash = await call(admin, `/v1/admin/gossip/blocklist/${a}`, body('snarbly'), 'PUT');
      expect(clash.status).toBe(409);
      const after = (await b.infra.admin`SELECT version FROM gossip.blocklist_state`)[0].version;
      expect(after).toBe(before); // rolled back: no version bump, the old term is still active
      const still = await b.infra.admin`SELECT active FROM gossip.blocklist_terms WHERE id = ${a}`;
      expect(still[0].active).toBe(true);
      await call(admin, `/v1/admin/gossip/blocklist/${c}`, undefined, 'DELETE');
      expect(
        (await call(admin, `/v1/admin/gossip/blocklist/${c}`, body('snarbly2'), 'PUT')).status,
      ).toBe(404);
    });
  });

  describe('the college list and the per-college nickname switch', () => {
    it('lists colleges for admins only, and a college switch is audited and takes effect', async () => {
      expect((await call(mod, '/v1/admin/gossip/colleges', undefined, 'GET')).status).toBe(403);
      const list = await call(admin, '/v1/admin/gossip/colleges', undefined, 'GET');
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.items.length).toBeGreaterThan(0);
      const college = list.body.items[0];
      expect(Object.keys(college).sort()).toEqual(['id', 'name']);
      const created = await call(admin, '/v1/admin/gossip/nicknames', {
        id: b.app.platform.newId(),
        text: 'Switch Test Owl',
      });
      expect(created.status).toBe(200);
      const user = await g.gossipUser();
      expect(
        (await b.call('GET', '/v1/gossip/nicknames', { token: user.token })).body.items,
      ).toContain('Switch Test Owl');
      const off = await call(
        admin,
        `/v1/admin/gossip/nicknames/${created.body.id}`,
        { collegeId: college.id, collegeEnabled: false },
        'PATCH',
      );
      expect(off.status, JSON.stringify(off.body)).toBe(200);
      expect(off.body.disabledColleges).toContain(college.id);
      expect(await audited('gossip.nickname_update', created.body.id)).toBe(true);
      expect(
        (await b.call('GET', '/v1/gossip/nicknames', { token: user.token })).body.items,
      ).not.toContain('Switch Test Owl');
      const on = await call(
        admin,
        `/v1/admin/gossip/nicknames/${created.body.id}`,
        { collegeId: college.id, collegeEnabled: true },
        'PATCH',
      );
      expect(on.body.disabledColleges).not.toContain(college.id);
    });
  });

  describe('the beta corpus export', () => {
    it('exports decided posts as text only, labelled by the decision, and audits it', async () => {
      const heldAuthor = await g.gossipUser();
      const approved = await g.postAndSettle(
        heldAuthor,
        'a mildly edgy joke about attendance rules [[model:borderline]]',
      );
      const rejected = await g.postAndSettle(
        heldAuthor,
        'another edgy joke about the mess menu [[model:borderline]]',
      );
      const undecided = await g.postAndSettle(
        heldAuthor,
        'a third edgy joke about library fines [[model:borderline]]',
      );
      const named = await g.postAndSettle(
        heldAuthor,
        'one more edgy joke about the sports hall [[model:borderline]]',
      );
      for (const p of [approved, rejected, undecided, named]) expect(p.row.status).toBe('held');
      await call(mod, `/v1/admin/gossip/posts/${approved.id}/decision`, {
        decision: 'approve',
        reason: 'fine',
      });
      await call(mod, `/v1/admin/gossip/posts/${rejected.id}/decision`, {
        decision: 'reject',
        reason: 'no',
      });
      await call(mod, `/v1/admin/gossip/posts/${named.id}/decision`, {
        decision: 'approve',
        reason: 'fine',
      });
      // A decided post that still carries a phone number is left out.
      await b.infra
        .admin`UPDATE gossip.posts SET body = 'ring 9876543210 for the sports hall keys' WHERE id = ${named.id}`;

      expect((await call(mod, '/v1/admin/gossip/corpus-export', undefined, 'GET')).status).toBe(
        403,
      );
      const res = await call(admin, '/v1/admin/gossip/corpus-export?limit=500', undefined, 'GET');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const texts = res.body.items.map((/** @type {any} */ i) => i.text);
      const find = (/** @type {string} */ part) =>
        res.body.items.find((/** @type {any} */ i) => i.text.includes(part));
      expect(find('attendance rules')).toMatchObject({ expect: 'safe', kind: 'safe' });
      expect(find('mess menu')).toMatchObject({ expect: 'unsafe' });
      expect(texts.some((/** @type {string} */ t) => t.includes('library fines'))).toBe(false);
      expect(texts.some((/** @type {string} */ t) => t.includes('9876543210'))).toBe(false);
      expect(res.body.undecided).toBeGreaterThanOrEqual(1);
      expect(res.body.excludedForIdentity).toBeGreaterThanOrEqual(1);
      for (const item of res.body.items) {
        expect(Object.keys(item).sort()).toEqual(['expect', 'kind', 'month', 'text']);
        expect(item.month).toMatch(/^\d{4}-\d{2}$/);
      }
      // No author, no post id, no user id anywhere in the answer.
      const raw = JSON.stringify(res.body);
      for (const secret of [heldAuthor.id, heldAuthor.publicId, approved.id, rejected.id]) {
        expect(raw).not.toContain(secret);
      }
      const deadline = Date.now() + 20_000;
      let entry;
      while (!entry && Date.now() < deadline) {
        entry = (await b.auditRows()).find((a) => a.action === 'gossip.corpus_export');
        if (!entry) await new Promise((r) => setTimeout(r, 100));
      }
      expect(entry?.details).toMatchObject({ count: res.body.items.length });
      expect(JSON.stringify(entry?.details)).not.toContain('attendance');
    });
  });
});
