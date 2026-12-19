// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 27, Stage 8: high-risk admin actions against the real API. A moderator is refused
 * (403, nothing changes, nothing is audited as theirs); an admin succeeds and each change is
 * audited with the admin as actor.
 */
describe('admin high-risk actions: role matrix and audit (Phase 27)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {any} */
  let admin;
  /** @type {any} */
  let moderator;
  let adminToken = '';
  let moderatorToken = '';
  const auditBy = async (/** @type {string} */ actorId) =>
    b.infra.admin`SELECT action, target_type, target_id FROM admin.audit_log
      WHERE actor_id = ${actorId} AND action <> 'admin.login' ORDER BY created_at, id`;

  beforeAll(async () => {
    b = await startBackend();
    [admin, moderator] = [await b.createStaff('admin'), await b.createStaff('moderator')];
    adminToken = await admin.login();
    moderatorToken = await moderator.login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('ban, lift, unblock and flag: moderator 403, admin succeeds and is audited', async () => {
    const [target, blocker] = [await b.signUp(), await b.signUp()];
    await b.call('POST', '/v1/blocks', {
      token: blocker.token,
      body: { targetId: target.publicId },
    });

    /** @type {[string, string, any][]} */
    const attempts = [
      ['POST', '/v1/admin/bans', { userId: target.publicId, reason: 'p27 role matrix' }],
      ['PUT', '/v1/admin/flags/p27.roles', { enabled: true, rules: [] }],
      [
        'POST',
        `/v1/admin/users/${blocker.publicId}/unblock`,
        { otherUserId: target.publicId, note: 'made in error' },
      ],
      ['GET', '/v1/admin/audit-log', undefined],
      ['GET', '/v1/admin/flags', undefined],
      ['GET', '/v1/admin/deletions/overdue', undefined],
    ];
    for (const [method, path, body] of attempts) {
      const res = await b.call(method, path, { token: moderatorToken, body });
      expect([method, path, res.status]).toEqual([method, path, 403]);
    }
    expect(await auditBy(moderator.id)).toEqual([]);
    // Nothing changed.
    const [banRows] = await b.infra.admin`SELECT count(*)::int AS n FROM safety.bans
      WHERE user_id = ${target.id}`;
    expect(banRows.n).toBe(0);

    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: target.publicId, reason: 'p27 role matrix' },
    });
    expect(ban.status).toBe(201);
    const lift = await b.call('POST', `/v1/admin/bans/${ban.body.banId}/lift`, {
      token: moderatorToken,
      body: {},
    });
    expect(lift.status).toBe(403);
    const lifted = await b.call('POST', `/v1/admin/bans/${ban.body.banId}/lift`, {
      token: adminToken,
      body: {},
    });
    expect(lifted.status).toBe(200);
    const flag = await b.call('PUT', '/v1/admin/flags/p27.roles', {
      token: adminToken,
      body: { enabled: true, rules: [] },
    });
    expect(flag.status).toBe(200);
    const unblocked = await b.call('POST', `/v1/admin/users/${blocker.publicId}/unblock`, {
      token: adminToken,
      body: { otherUserId: target.publicId, note: 'made in error' },
    });
    expect(unblocked.status).toBe(200);
    expect(unblocked.body).toEqual({ unblocked: true });

    // Every change is audited with the admin as actor (some arrive through the outbox).
    await expect
      .poll(async () => (await auditBy(admin.id)).length, { timeout: 20_000 })
      .toBeGreaterThanOrEqual(4);
    const actions = (await auditBy(admin.id)).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['ban.create', 'ban.lift', 'flag.put', 'block.remove']),
    );
    expect(await auditBy(moderator.id)).toEqual([]);
    const list = await b.call('GET', '/v1/admin/audit-log', { token: adminToken });
    expect(list.status).toBe(200);
  });

  it('a student token and no token never reach an admin route', async () => {
    const user = await b.signUp();
    for (const path of ['/v1/admin/audit-log', '/v1/admin/flags', '/v1/admin/bans']) {
      expect((await b.call('GET', path, { token: user.token })).status).toBe(401);
      expect((await b.call('GET', path)).status).toBe(401);
    }
  });

  it('appeals: an upheld appeal keeps the ban, a decided appeal cannot be decided again, both audited', async () => {
    const reviewer = await b.createStaff('moderator');
    const reviewerToken = await reviewer.login();
    const user = await b.signUp();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: user.publicId, reason: 'p27 appeal upheld' },
    });
    expect(ban.status).toBe(201);
    await expect
      .poll(
        async () =>
          (await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`)[0].status,
        { timeout: 20_000 },
      )
      .toBe('banned');
    await b.call('POST', '/v1/auth/otp', { body: { email: user.email, turnstileToken: 'dev' } });
    const code = b.mail.filter((m) => m.to === user.email.toLowerCase()).at(-1)?.code;
    const refused = await b.call('POST', '/v1/auth/verify', {
      body: { email: user.email, code, device: { platform: 'ios' } },
    });
    const token = refused.body.error.details.appealToken;
    const appeal = await b.call('POST', '/v1/appeals', {
      body: { token, statement: 'I did not send those messages, please check again.' },
    });
    expect(appeal.status).toBe(201);
    const path = `/v1/admin/appeals/${appeal.body.appealId}/decision`;

    // Students never decide appeals.
    expect((await b.call('POST', path, { token: user.token, body: {} })).status).toBe(401);
    const upheld = await b.call('POST', path, {
      token: reviewerToken,
      body: { decision: 'upheld', note: 'Messages confirmed.' },
    });
    expect(upheld.status).toBe(200);
    expect(upheld.body.status).toBe('upheld');
    const again = await b.call('POST', path, {
      token: adminToken,
      body: { decision: 'overturned', note: 'Second look.' },
    });
    expect(again.status).toBe(409);
    expect((await b.call('POST', '/v1/appeals/status', { body: { token } })).body.status).toBe(
      'upheld',
    );
    // The ban stays.
    const [row] = await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`;
    expect(row.status).toBe('banned');
    await expect
      .poll(async () => (await auditBy(reviewer.id)).map((r) => r.action), { timeout: 20_000 })
      .toEqual(['appeal.upheld']);
  });
});
