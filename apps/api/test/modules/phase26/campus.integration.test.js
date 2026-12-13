// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCollege } from '../../../scripts/college-add.js';
import { backfillCampuses } from '../../../scripts/campus-backfill.js';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, COLLEGE_ID, startBackend } from '../phase10/harness.js';

const JIIT_ID = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e71';
const JIIT_DOMAIN = 'mail.jiit.ac.in';

/**
 * Phase 26, stage A: the college from the email domain, campuses (JIIT's two sectors, one default
 * campus elsewhere), the once-only picker, admin-approved changes and the backfill script.
 */
describe('college and campus (Phase 26A)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend({ COLLEGE_HUB_ENABLED: 'true' });
    await b.infra
      .admin`INSERT INTO platform.colleges (id, name, short_name, email_domains, cluster_id, city)
      VALUES (${JIIT_ID}, 'Jaypee Institute of Information Technology', 'JIIT', ${[JIIT_DOMAIN]},
        ${CLUSTER}, 'Noida')`;
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop());

  /** @param {string} token */
  const myCampus = (token) => b.call('GET', '/v1/me/campus', { token });

  it('gives every college campuses: JIIT two sectors, the rest one default', async () => {
    const rows = await b.infra.admin`SELECT college_id, name, slug FROM platform.campuses
      WHERE college_id IN (${COLLEGE_ID}, ${JIIT_ID}) ORDER BY college_id, slug`;
    expect(rows.map((r) => [r.college_id, r.slug])).toEqual([
      [COLLEGE_ID, 'main'],
      [JIIT_ID, 'sector-128'],
      [JIIT_ID, 'sector-62'],
    ]);
  });

  it('a one-campus college: campus set at sign-up, no picker, plain label', async () => {
    const s = await b.signUp();
    const [row] = await b.infra.admin`SELECT campus_id FROM identity.users WHERE id = ${s.id}`;
    expect(row.campus_id).not.toBeNull();
    const res = await myCampus(s.token);
    expect(res.status).toBe(200);
    expect(res.body.college.id).toBe(COLLEGE_ID);
    expect(res.body.cluster.id).toBe(CLUSTER);
    expect(res.body.needsCampus).toBe(false);
    expect(res.body.campus.slug).toBe('main');
    expect(res.body.label).toBe('Northfield Institute');
    const again = await b.call('PUT', '/v1/me/campus', {
      token: s.token,
      body: { campusId: res.body.campus.id },
    });
    expect(again.status).toBe(409);
  });

  it('JIIT: college from the email domain, the picker once, then locked', async () => {
    const s = await b.signUp({ email: `p26-a@${JIIT_DOMAIN}` });
    const first = await myCampus(s.token);
    expect(first.status).toBe(200);
    expect(first.body.college).toMatchObject({ id: JIIT_ID, shortName: 'JIIT' });
    expect(first.body.needsCampus).toBe(true);
    expect(first.body.campus).toBeNull();
    expect(first.body.campuses.map((/** @type {any} */ c) => c.name).sort()).toEqual([
      'Sector 128',
      'Sector 62',
    ]);
    const sec62 = first.body.campuses.find((/** @type {any} */ c) => c.slug === 'sector-62');
    const sec128 = first.body.campuses.find((/** @type {any} */ c) => c.slug === 'sector-128');

    // A campus of another college is refused.
    const [other] = await b.infra
      .admin`SELECT id FROM platform.campuses WHERE college_id = ${COLLEGE_ID}`;
    const wrong = await b.call('PUT', '/v1/me/campus', {
      token: s.token,
      body: { campusId: other.id },
    });
    expect(wrong.status).toBe(400);

    const set = await b.call('PUT', '/v1/me/campus', {
      token: s.token,
      body: { campusId: sec62.id },
    });
    expect(set.status).toBe(200);
    expect(set.body.needsCampus).toBe(false);
    expect(set.body.label).toBe('JIIT · Sector 62');

    // Picked once: a second PUT is a conflict, even to the other sector.
    const twice = await b.call('PUT', '/v1/me/campus', {
      token: s.token,
      body: { campusId: sec128.id },
    });
    expect(twice.status).toBe(409);
  });

  it('a change request: one pending, admin approves, the campus moves; audited', async () => {
    const s = await b.signUp({ email: `p26-b@${JIIT_DOMAIN}` });
    const ctx = (await myCampus(s.token)).body;
    const sec62 = ctx.campuses.find((/** @type {any} */ c) => c.slug === 'sector-62');
    const sec128 = ctx.campuses.find((/** @type {any} */ c) => c.slug === 'sector-128');
    await b.call('PUT', '/v1/me/campus', { token: s.token, body: { campusId: sec62.id } });

    const same = await b.call('POST', '/v1/me/campus/change-requests', {
      token: s.token,
      body: { campusId: sec62.id },
    });
    expect(same.status).toBe(400);

    const asked = await b.call('POST', '/v1/me/campus/change-requests', {
      token: s.token,
      body: { campusId: sec128.id, reason: 'Moved hostels' },
    });
    expect(asked.status).toBe(200);
    expect(asked.body.pendingRequest.toCampus.slug).toBe('sector-128');
    expect(asked.body.campus.slug).toBe('sector-62');

    const dup = await b.call('POST', '/v1/me/campus/change-requests', {
      token: s.token,
      body: { campusId: sec128.id },
    });
    expect(dup.status).toBe(409);

    const mod = await b.createStaff('moderator');
    const staffToken = await mod.login();
    const list = await b.call('GET', '/v1/admin/campus-requests', { token: staffToken });
    expect(list.status).toBe(200);
    const row = list.body.items.find((/** @type {any} */ r) => r.userId === s.publicId);
    expect(row).toMatchObject({
      college: 'JIIT',
      fromCampus: 'Sector 62',
      toCampus: 'Sector 128',
      reason: 'Moved hostels',
      status: 'pending',
    });

    const decided = await b.call('POST', `/v1/admin/campus-requests/${row.id}/decision`, {
      token: staffToken,
      body: { decision: 'approved' },
    });
    expect(decided.status).toBe(200);
    expect(decided.body.status).toBe('approved');
    const again = await b.call('POST', `/v1/admin/campus-requests/${row.id}/decision`, {
      token: staffToken,
      body: { decision: 'rejected', note: 'late' },
    });
    expect(again.status).toBe(409);

    const after = (await myCampus(s.token)).body;
    expect(after.campus.slug).toBe('sector-128');
    expect(after.pendingRequest).toBeNull();
    const audit = await b.auditRowsAtLeast(1);
    expect(audit.some((a) => a.action === 'identity.campus_request_approved')).toBe(true);
  });

  it('a pending request can be withdrawn; rejected requests leave the campus alone', async () => {
    const s = await b.signUp({ email: `p26-c@${JIIT_DOMAIN}` });
    const ctx = (await myCampus(s.token)).body;
    const [a, z] = ctx.campuses;
    await b.call('PUT', '/v1/me/campus', { token: s.token, body: { campusId: a.id } });
    await b.call('POST', '/v1/me/campus/change-requests', {
      token: s.token,
      body: { campusId: z.id },
    });
    const cancelled = await b.call('DELETE', '/v1/me/campus/change-requests', { token: s.token });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.pendingRequest).toBeNull();

    await b.call('POST', '/v1/me/campus/change-requests', {
      token: s.token,
      body: { campusId: z.id },
    });
    const staffToken = await (await b.createStaff('moderator')).login();
    const list = await b.call('GET', '/v1/admin/campus-requests', { token: staffToken });
    const row = list.body.items.find((/** @type {any} */ r) => r.userId === s.publicId);
    const rejected = await b.call('POST', `/v1/admin/campus-requests/${row.id}/decision`, {
      token: staffToken,
      body: { decision: 'rejected', note: 'No proof' },
    });
    expect(rejected.body).toMatchObject({ status: 'rejected', note: 'No proof' });
    expect((await myCampus(s.token)).body.campus.id).toBe(a.id);
  });

  it('the panel is listed for moderators', async () => {
    const staffToken = await (await b.createStaff('moderator')).login();
    const panels = await b.call('GET', '/v1/admin/panels', { token: staffToken });
    expect(panels.status, JSON.stringify(panels.body)).toBe(200);
    expect(panels.body.items.map((/** @type {any} */ p) => p.id)).toContain(
      'identity.campus-requests',
    );
  });

  it('the backfill sets one-campus students only and is idempotent', async () => {
    const s = await b.signUp();
    const j = await b.signUp({ email: `p26-d@${JIIT_DOMAIN}` });
    await b.infra.admin`UPDATE identity.users SET campus_id = NULL WHERE id IN (${s.id}, ${j.id})`;
    const first = await backfillCampuses({ sql: b.infra.admin, batch: 1 });
    expect(first.updated).toBeGreaterThanOrEqual(1);
    const rows = await b.infra.admin`SELECT id, campus_id FROM identity.users
      WHERE id IN (${s.id}, ${j.id})`;
    const byId = new Map(rows.map((r) => [r.id, r.campus_id]));
    expect(byId.get(s.id)).not.toBeNull();
    expect(byId.get(j.id)).toBeNull();
    expect((await backfillCampuses({ sql: b.infra.admin })).updated).toBe(0);
  });

  it('college-add --campuses replaces the default campus', async () => {
    const result = await addCollege({
      sql: b.infra.admin,
      newId: b.app.platform.newId,
      name: 'Two Site College',
      city: 'Pune',
      cluster: 'Test',
      domains: ['twosite.example.edu'],
      inviteOnly: false,
      campuses: ['North Site', 'South Site'],
    });
    const rows = await b.infra.admin`SELECT slug FROM platform.campuses
      WHERE college_id = ${result.collegeId} ORDER BY slug`;
    expect(rows.map((r) => r.slug)).toEqual(['north-site', 'south-site']);
  });
});
