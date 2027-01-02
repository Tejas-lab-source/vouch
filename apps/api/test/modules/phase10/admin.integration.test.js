// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { collect, startBackend } from './harness.js';

describe('admin backend: sign-in, roles, audit, flags, panels (Phase 10)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {Awaited<ReturnType<Awaited<ReturnType<typeof startBackend>>['createStaff']>>} */
  let admin;
  /** @type {Awaited<ReturnType<Awaited<ReturnType<typeof startBackend>>['createStaff']>>} */
  let moderator;
  let adminToken = '';
  let moderatorToken = '';

  beforeAll(async () => {
    b = await startBackend();
    [admin, moderator] = [await b.createStaff('admin'), await b.createStaff('moderator')];
    adminToken = await admin.login();
    moderatorToken = await moderator.login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('sign-in needs the right password and the current code; every failure looks the same', async () => {
    const wrongPassword = await b.call('POST', '/v1/admin/auth/login', {
      body: { email: admin.email, password: 'not it at all', totp: await admin.code() },
    });
    const wrongCode = await b.call('POST', '/v1/admin/auth/login', {
      body: { email: admin.email, password: admin.password, totp: '000000' },
    });
    const unknown = await b.call('POST', '/v1/admin/auth/login', {
      body: { email: 'nobody@staff.example.com', password: admin.password, totp: '123456' },
    });
    for (const res of [wrongPassword, wrongCode, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({
        code: 'UNAUTHENTICATED',
        message: 'The email, password or code is wrong.',
      });
    }
  }, 70_000);

  it('a TOTP code is accepted once (replay refused)', async () => {
    const code = await moderator.code();
    const first = await b.call('POST', '/v1/admin/auth/login', {
      body: { email: moderator.email, password: moderator.password, totp: code },
    });
    expect(first.status).toBe(200);
    expect(first.body.admin).toEqual({ displayName: expect.any(String), role: 'moderator' });
    const replay = await b.call('POST', '/v1/admin/auth/login', {
      body: { email: moderator.email, password: moderator.password, totp: code },
    });
    expect(replay.status).toBe(401);
  }, 70_000);

  it('a user token, an admin token without MFA, and no token are all refused', async () => {
    const user = await b.signUp();
    expect((await b.call('GET', '/v1/admin/reports', { token: user.token })).status).toBe(401);
    const noMfa = await b.keys.sign({ sub: admin.id }, { audience: 'vouch:admin' });
    const res = await b.call('GET', '/v1/admin/reports', { token: noMfa });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MFA_REQUIRED');
    expect((await b.call('GET', '/v1/admin/reports')).status).toBe(401);
  });

  it('a disabled account is refused at once, even with a valid token', async () => {
    const staff = await b.createStaff('moderator');
    const token = await staff.login();
    expect((await b.call('GET', '/v1/admin/reports', { token })).status).toBe(200);
    await b.infra.admin`UPDATE admin.admin_users SET status = 'disabled' WHERE id = ${staff.id}`;
    expect((await b.call('GET', '/v1/admin/reports', { token })).status).toBe(401);
  }, 70_000);

  it('moderators cannot use admin-only routes', async () => {
    const forbidden = [
      ['GET', '/v1/admin/audit-log'],
      ['GET', '/v1/admin/flags'],
      ['GET', '/v1/admin/deletions/overdue'],
    ];
    for (const [method, path] of forbidden) {
      expect((await b.call(method, path, { token: moderatorToken })).status).toBe(403);
    }
    const target = await b.signUp();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: moderatorToken,
      body: { userId: target.publicId, reason: 'spam' },
    });
    expect(ban.status).toBe(403);
  });

  it('panels come from module manifests, filtered by role', async () => {
    const forAdmin = await b.call('GET', '/v1/admin/panels', { token: adminToken });
    const forModerator = await b.call('GET', '/v1/admin/panels', { token: moderatorToken });
    const ids = (/** @type {any} */ r) => r.body.items.map((/** @type {any} */ p) => p.id).sort();
    // Phase 15A, Stage 4 added the priority, chat-flag, rule, appeal and request panels.
    const STAGE_4 = [
      'safety.appeals',
      'safety.chat-flags',
      'safety.chat-rules',
      'safety.priority-cases',
      'safety.verification-requests',
      // Phase 30 (owner fix 1): face templates that failed every retry.
      'safety.face-templates',
    ];
    // Phase 15B added club access requests (moderators) and clubs and posters (admins).
    const CLUBS = [
      'clubs.club-requests',
      'clubs.post-reviews',
      'clubs.posts',
      'safety.content-reports',
      // Phase 26E: club handovers (moderators).
      'clubs.club-handovers',
    ];
    // Phase 19: the Gossip queues (moderators) and nickname and blocklist editors (admins).
    const GOSSIP = ['gossip.urgent', 'gossip.review', 'gossip.reported'];
    // Phase 23: host applications, event approvals and rating flags (moderators); the catalog (admins).
    const EVENTS = ['events.host-applications', 'events.approvals', 'events.rating-flags'];
    expect(ids(forAdmin)).toEqual(
      [
        'admin.audit-log',
        // Phase 33: college opening dates (admins).
        'admin.college-openings',
        'admin.deletions',
        'admin.flags',
        'admin.grievances',
        'admin.lawful-requests',
        'safety.bans',
        'safety.photo-reviews',
        'safety.reports',
        'safety.restrictions',
        'safety.restrictions-review',
        'safety.verification-reviews',
        ...STAGE_4,
        ...CLUBS,
        'clubs.clubs',
        'clubs.clubs-no-campus',
        'clubs.club-posters',
        ...GOSSIP,
        'gossip.nicknames',
        'gossip.blocklist',
        ...EVENTS,
        'events.categories',
        'events.localities',
        'search.anomalies',
        'identity.campus-requests',
        'chat.game-decks',
        'discovery.experiments',
        'discovery.fairness',
        'discovery.metrics',
      ].sort(),
    );
    expect(ids(forModerator)).toEqual(
      [
        'safety.photo-reviews',
        'safety.reports',
        'safety.restrictions-review',
        'safety.verification-reviews',
        ...STAGE_4,
        ...CLUBS,
        ...GOSSIP,
        ...EVENTS,
        'search.anomalies',
        'identity.campus-requests',
      ].sort(),
    );
  });

  it('a flag edit is stored, audited, broadcast as config.changed and visible in GET /v1/config', async () => {
    const user = await b.signUp();
    const socket = await b.socket(user.token);
    const changed = collect(socket, 'config.changed');
    const before = await b.call('GET', '/v1/config', { token: user.token });
    expect(before.status).toBe(200);
    expect(before.body.flags['chat.links']).toBeUndefined();
    expect(before.body.college).toMatchObject({ name: 'Northfield Institute' });
    const put = await b.call('PUT', '/v1/admin/flags/chat.links', {
      token: adminToken,
      body: { enabled: true, rules: [] },
    });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ key: 'chat.links', enabled: true, rules: [] });
    await expect.poll(() => changed.length, { timeout: 10_000 }).toBeGreaterThan(0);
    const after = await b.call('GET', '/v1/config', { token: user.token });
    expect(after.body.flags['chat.links']).toBe(true);
    const signedOut = await b.call('GET', '/v1/config');
    expect(signedOut.status).toBe(200);
    expect(signedOut.body.college).toBeNull();
    const listed = await b.call('GET', '/v1/admin/flags', { token: adminToken });
    expect(listed.body.items.map((/** @type {any} */ f) => f.key)).toContain('chat.links');
    // Never-saved flags the apps read are listed too, so staff can turn them on.
    const keys = listed.body.items.map((/** @type {any} */ f) => f.key);
    for (const key of ['club.feed', 'feed.v2', 'events.v1', 'search.v1', 'onboarding.v2']) {
      expect(keys).toContain(key);
    }
    socket.disconnect();
  });

  it('every admin action is audited, with no notes or personal data', async () => {
    const target = await b.signUp();
    const other = await b.signUp();
    await b.call('POST', '/v1/blocks', { token: target.token, body: { targetId: other.publicId } });
    const start = (await b.auditRows()).length;

    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: target.publicId, reason: 'harassment, note with a name: Asha' },
    });
    expect(ban.status).toBe(201);
    const lift = await b.call('POST', `/v1/admin/bans/${ban.body.banId}/lift`, {
      token: adminToken,
      body: {},
    });
    expect(lift.status).toBe(200);
    const again = await b.call('POST', `/v1/admin/bans/${ban.body.banId}/lift`, {
      token: adminToken,
      body: {},
    });
    expect(again.status).toBe(200);
    const unblock = await b.call('POST', `/v1/admin/users/${target.publicId}/unblock`, {
      token: adminToken,
      body: { otherUserId: other.publicId, note: 'blocked by mistake' },
    });
    expect(unblock.body).toEqual({ unblocked: true });

    const active = await b.call('GET', '/v1/admin/bans', { token: adminToken });
    expect(active.body.items.some((/** @type {any} */ x) => x.banId === ban.body.banId)).toBe(
      false,
    );
    const all = await b.call('GET', '/v1/admin/bans?active=false', { token: adminToken });
    expect(all.body.items.find((/** @type {any} */ x) => x.banId === ban.body.banId)).toMatchObject(
      {
        userId: target.publicId,
        liftedAt: expect.any(String),
      },
    );
    const rows = (await b.auditRowsAtLeast(start + 4)).slice(start);
    expect(rows.map((r) => r.action)).toEqual([
      'ban.create',
      'ban.lift',
      'ban.lift',
      'block.remove',
    ]);
    expect(JSON.stringify(rows)).not.toContain('Asha');
    expect(JSON.stringify(rows)).not.toContain('mistake');

    const log = await b.call(
      'GET',
      `/v1/admin/audit-log?targetType=user&targetId=${target.publicId}`,
      {
        token: adminToken,
      },
    );
    expect(log.status).toBe(200);
    expect(log.body.items.map((/** @type {any} */ e) => e.action)).toEqual([
      'block.remove',
      'ban.create',
    ]);
    expect(log.body.items[0].actorName).toMatch(/^admin /);
    // Reads are not actions: they write nothing.
    const count = (await b.auditRows()).length;
    await b.call('GET', '/v1/admin/reports', { token: adminToken });
    await b.call('GET', `/v1/admin/users/${target.publicId}`, { token: adminToken });
    expect((await b.auditRows()).length).toBe(count);
  });

  it('an action never happens without its audit entry: a failed audit write rolls the action back (ADR 0025)', async () => {
    const target = await b.signUp();
    const [{ id: userId }] = await b.infra
      .admin`SELECT id FROM identity.users WHERE public_id = ${target.publicId}`;
    const auditOf = async () =>
      b.infra.admin`SELECT action FROM admin.audit_log WHERE target_id = ${target.publicId}`;
    // Inject a failure between the change and its audit entry: the outbox refuses the event.
    await b.infra.admin`ALTER TABLE platform.outbox ADD CONSTRAINT test_no_audit
      CHECK (name <> 'audit.recorded.v1') NOT VALID`;
    try {
      const ban = await b.call('POST', '/v1/admin/bans', {
        token: adminToken,
        body: { userId: target.publicId, reason: 'spam' },
      });
      expect(ban.status).toBe(500);
      const flag = await b.call('PUT', '/v1/admin/flags/test.audit', {
        token: adminToken,
        body: { enabled: true, rules: [] },
      });
      // Admin's own changes insert the entry directly (no outbox), so this one goes through.
      expect(flag.status).toBe(200);
    } finally {
      await b.infra.admin`ALTER TABLE platform.outbox DROP CONSTRAINT test_no_audit`;
    }
    expect(await b.infra.admin`SELECT 1 FROM safety.bans WHERE user_id = ${userId}`).toHaveLength(
      0,
    );
    expect(await auditOf()).toHaveLength(0);

    // The same for admin's own changes: the audit insert fails, so the flag edit rolls back.
    await b.infra.admin`ALTER TABLE admin.audit_log ADD CONSTRAINT test_no_flag_audit
      CHECK (action <> 'flag.put') NOT VALID`;
    try {
      const flag = await b.call('PUT', '/v1/admin/flags/test.audit', {
        token: adminToken,
        body: { enabled: false, rules: [] },
      });
      expect(flag.status).toBe(500);
    } finally {
      await b.infra.admin`ALTER TABLE admin.audit_log DROP CONSTRAINT test_no_flag_audit`;
    }
    const [stored] = await b.infra
      .admin`SELECT enabled FROM platform.feature_flags WHERE key = 'test.audit'`;
    expect(stored?.enabled).toBe(true);

    // Without the failure, the same action commits with exactly one entry.
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: target.publicId, reason: 'spam' },
    });
    expect(ban.status).toBe(201);
    await expect
      .poll(async () => (await auditOf()).map((r) => r.action), { timeout: 20_000 })
      .toEqual(['ban.create']);
  });

  it('looks a user up by public id', async () => {
    const user = await b.signUp();
    // The profile row is created by profiles' user.created.v1 consumer, shortly after sign-up.
    await expect
      .poll(
        async () =>
          (await b.call('GET', `/v1/admin/users/${user.publicId}`, { token: moderatorToken })).body
            .profileStatus,
        { timeout: 20_000 },
      )
      .toBe('pending');
    const res = await b.call('GET', `/v1/admin/users/${user.publicId}`, { token: moderatorToken });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      userId: user.publicId,
      status: 'active',
      profileStatus: 'pending',
      collegeName: 'Northfield Institute',
      reportsReceived: 0,
      activeBan: null,
      // Phase 24: discovery settings for staff (names, never counts).
      discovery: {
        homeCluster: expect.any(String),
        discoveryCluster: null,
        collegeFilter: 'all_colleges',
        collegeVisibility: 'all_colleges',
        activatedAt: null,
      },
    });
    expect(
      (await b.call('GET', '/v1/admin/users/unknownUserId000000', { token: adminToken })).status,
    ).toBe(404);
  });
});
