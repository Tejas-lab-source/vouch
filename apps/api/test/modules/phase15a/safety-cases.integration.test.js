// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

const MINUTE = 60_000;

/**
 * Phase 15A, Stage 4 (ADRs 0033–0035) on the real stack: "disable first" for intimate images
 * and impersonation, the SLA alert, wrongful reports, eligible reporters and bursts, chat
 * scanning with rule precision, warnings, verification requests, appeals and the
 * conversation download.
 */
describe('safety cases (Phase 15A, Stage 4)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let adminToken;

  beforeAll(async () => {
    b = await startBackend();
    mod = await (await b.createStaff('moderator')).login();
    adminToken = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** Makes an account old enough to count as a reporter. @param {{ id: string }} u @param {number} days */
  const ageAccount = (u, days) =>
    b.infra.admin`UPDATE identity.users SET created_at = now() - make_interval(days => ${days})
      WHERE id = ${u.id}`;

  /** @param {any} user @param {Record<string, unknown>} body */
  const report = (user, body) => b.call('POST', '/v1/reports', { token: user.token, body });

  /** @param {string} id */
  const reportRow = async (id) =>
    (
      await b.infra.admin`SELECT status, category, priority, via, burst, sla_due_at,
          content_disabled_at, restored_at, created_at
        FROM safety.reports WHERE id = ${id}`
    )[0];

  /** @param {string} userId */
  const profileOf = async (userId) =>
    (
      await b.infra
        .admin`SELECT status, hidden_reasons FROM profiles.profiles WHERE user_id = ${userId}`
    )[0];

  /** @param {any} socket @param {string} conversationId @param {string} body */
  const send = async (socket, conversationId, body) => {
    const ack = await socket.emitWithAck('message.send', {
      conversationId,
      clientMsgId: randomUUID(),
      kind: 'text',
      body,
    });
    expect(ack.ok).toBe(true);
    const [row] = await b.infra.admin`SELECT max(seq)::int AS seq FROM chat.messages
      WHERE conversation_id = ${conversationId}`;
    return /** @type {number} */ (row.seq);
  };

  it('intimate image: photos, messages and the profile are disabled in under a minute; a moderator restores them', async () => {
    const [victim, target] = [await b.signUp(), await b.signUp()];
    const conversationId = await b.match(victim, target);
    const socket = await b.socket(target.token);
    const seq = await send(socket, conversationId, 'look at this');
    socket.close();
    const photos = await b.infra.admin`SELECT id FROM profiles.photos
      WHERE user_id = ${target.id} AND status = 'approved' ORDER BY position`;

    const started = Date.now();
    const filed = await report(victim, {
      targetId: target.publicId,
      context: 'chat',
      conversationId,
      reason: 'intimate_image',
      photoIndexes: [0],
      messageSeqs: [seq],
    });
    expect(filed.status).toBe(201);
    const reportId = filed.body.reportId;

    // No human in the loop: the profile is hidden and the photo disabled before the reply,
    // the message as soon as chat consumes the event.
    const row = await reportRow(reportId);
    expect(row).toMatchObject({ category: 'intimate_image', priority: 'ncii', via: 'app' });
    expect(row.content_disabled_at).not.toBeNull();
    expect(row.sla_due_at.getTime() - row.created_at.getTime()).toBe(2 * 60 * MINUTE);
    expect((await profileOf(target.id)).hidden_reasons).toContain('priority_report');
    const [photo] = await b.infra
      .admin`SELECT disabled_at FROM profiles.photos WHERE id = ${photos[0]?.id}`;
    expect(photo.disabled_at).not.toBeNull();
    await eventually(async () => {
      const [m] = await b.infra.admin`SELECT disabled_at FROM chat.messages
        WHERE conversation_id = ${conversationId} AND seq = ${seq}`;
      return m.disabled_at ? m : null;
    }, WAIT_MS);
    expect(Date.now() - started).toBeLessThan(MINUTE);
    const history = await b.call('GET', `/v1/conversations/${conversationId}/messages`, {
      token: victim.token,
    });
    expect(history.body.items.some((/** @type {any} */ m) => m.seq === seq)).toBe(false);

    // The priority queue shows it first, with its deadline.
    const queue = await b.call('GET', '/v1/admin/reports?priority=any_priority', { token: mod });
    expect(queue.status).toBe(200);
    const listed = queue.body.items.find((/** @type {any} */ r) => r.reportId === reportId);
    expect(listed).toMatchObject({ category: 'intimate_image', priority: 'ncii' });
    expect(listed.contentDisabledAt).toBeTruthy();

    // Restore after review: everything comes back and the restore is audited.
    const restored = await b.call('POST', `/v1/admin/reports/${reportId}/actions`, {
      token: mod,
      body: { action: 'restore', note: 'not an intimate image' },
    });
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('dismissed');
    expect((await reportRow(reportId)).restored_at).not.toBeNull();
    expect((await profileOf(target.id)).hidden_reasons ?? []).not.toContain('priority_report');
    const [again] = await b.infra
      .admin`SELECT disabled_at FROM profiles.photos WHERE id = ${photos[0]?.id}`;
    expect(again.disabled_at).toBeNull();
    await eventually(async () => {
      const [m] = await b.infra.admin`SELECT disabled_at FROM chat.messages
        WHERE conversation_id = ${conversationId} AND seq = ${seq}`;
      return m.disabled_at === null ? m : null;
    }, WAIT_MS);
    await eventually(async () => {
      const rows = await b.auditRows();
      return rows.some((r) => r.action === 'report.restored' && r.target_id === reportId) || null;
    }, WAIT_MS);
  });

  it('"they are using my photos" is impersonation: hidden at once on the 2-hour clock', async () => {
    const [victim, target] = [await b.signUp(), await b.signUp()];
    await b.completeProfile(target);
    const filed = await report(victim, {
      targetId: target.publicId,
      context: 'profile',
      reason: 'fake_profile',
      photosAreMine: true,
    });
    expect(filed.status).toBe(201);
    const row = await reportRow(filed.body.reportId);
    expect(row).toMatchObject({ category: 'impersonation', priority: 'ncii' });
    expect(row.content_disabled_at).not.toBeNull();
    expect((await profileOf(target.id)).status).toBe('hidden');
  });

  it('alerts staff about an unreviewed NCII case at 1 hour (not at 12/20 h)', async () => {
    const [victim, target] = [await b.signUp(), await b.signUp()];
    await b.completeProfile(target);
    const filed = await report(victim, {
      targetId: target.publicId,
      context: 'profile',
      reason: 'intimate_image',
    });
    const reportId = filed.body.reportId;
    await b.infra.admin`UPDATE safety.reports SET created_at = now() - interval '61 minutes'
      WHERE id = ${reportId}`;
    await b.app.platform.jobs.add('safety.slaTick', {});
    const alert = await eventually(
      () =>
        b.alerts.find((a) => a.text.includes(reportId) && a.subject.startsWith('[NCII]')) ?? null,
      WAIT_MS,
    );
    expect(alert.subject).toContain('intimate_image');
    expect(alert.text).not.toContain(target.publicId);
    // Once only.
    await b.app.platform.jobs.add('safety.slaTick', {});
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(
      b.alerts.filter((a) => a.text.includes(reportId) && a.subject.startsWith('[NCII]')),
    ).toHaveLength(1);
  });

  it('wrongful intimate-image reports: a warning at the 2nd restore, then one report a day', async () => {
    const reporter = await b.signUp();
    const restoreOne = async () => {
      const target = await b.signUp();
      await b.completeProfile(target);
      const filed = await report(reporter, {
        targetId: target.publicId,
        context: 'profile',
        reason: 'intimate_image',
      });
      expect(filed.status).toBe(201);
      const done = await b.call('POST', `/v1/admin/reports/${filed.body.reportId}/actions`, {
        token: mod,
        body: { action: 'restore', note: 'not intimate' },
      });
      expect(done.status).toBe(200);
      return target;
    };
    await restoreOne();
    expect((await b.call('GET', '/v1/me/warnings', { token: reporter.token })).body.items).toEqual(
      [],
    );
    await restoreOne();
    const warned = await b.call('GET', '/v1/me/warnings', { token: reporter.token });
    expect(warned.body.items).toHaveLength(1);
    expect(warned.body.items[0].acknowledgedAt).toBeNull();
    const ack = await b.call('POST', `/v1/me/warnings/${warned.body.items[0].warningId}/ack`, {
      token: reporter.token,
      body: {},
    });
    expect(ack.status).toBe(200);
    expect(ack.body.acknowledgedAt).toBeTruthy();
    const last = await restoreOne();
    const [standing] = await b.infra.admin`SELECT wrongful_reports, limited_until
      FROM safety.reporter_standing WHERE user_id = ${reporter.id}`;
    expect(standing.wrongful_reports).toBe(3);
    expect(standing.limited_until.getTime()).toBeGreaterThan(Date.now());
    // Three reports were already filed today: the limit (one a day) refuses the next.
    const refused = await report(reporter, {
      targetId: last.publicId,
      context: 'profile',
      reason: 'spam',
    });
    expect(refused.status).toBe(429);
  });

  it('only reporters with older accounts count toward a hide; linked new accounts are a burst', async () => {
    const target = await b.signUp();
    await b.completeProfile(target);
    // Three accounts made minutes apart (the default REPORT_BURST_LINKED is 3).
    const fresh = [await b.signUp(), await b.signUp(), await b.signUp()];
    const ids = [];
    for (const r of fresh) {
      const filed = await report(r, {
        targetId: target.publicId,
        context: 'profile',
        reason: 'spam',
      });
      ids.push(filed.body.reportId);
    }
    expect((await profileOf(target.id)).status).toBe('active');
    expect((await reportRow(ids[2])).burst).toBe(true);

    // Three established accounts, created weeks apart: they count, and hide the profile.
    const other = await b.signUp();
    await b.completeProfile(other);
    const older = [await b.signUp(), await b.signUp(), await b.signUp()];
    await ageAccount(older[0], 10);
    await ageAccount(older[1], 40);
    await ageAccount(older[2], 80);
    for (const r of older) {
      await report(r, { targetId: other.publicId, context: 'profile', reason: 'spam' });
    }
    expect((await profileOf(other.id)).status).toBe('hidden');
  });

  it('chat scanning flags a money request with its context; moderator decisions give the rule a precision', async () => {
    const [asha, kabir] = [await b.signUp(), await b.signUp()];
    const conversationId = await b.match(asha, kabir);
    const socket = await b.socket(kabir.token);
    await send(socket, conversationId, 'hey, how was the exam?');
    await send(socket, conversationId, 'can you send me money on gpay? urgent');
    socket.close();
    const flags = await eventually(async () => {
      const res = await b.call('GET', '/v1/admin/chat-flags', { token: mod });
      const mine = res.body.items.filter((/** @type {any} */ f) => f.senderId === kabir.publicId);
      return mine.length > 0 ? mine : null;
    }, WAIT_MS);
    expect(flags[0]).toMatchObject({ ruleId: 'money_request', ruleVersion: 1, status: 'open' });
    expect(flags[0].context.map((/** @type {any} */ m) => m.body)).toEqual([
      'hey, how was the exam?',
      'can you send me money on gpay? urgent',
    ]);
    const decided = await b.call('POST', `/v1/admin/chat-flags/${flags[0].flagId}/decision`, {
      token: mod,
      body: { decision: 'confirmed' },
    });
    expect(decided.status).toBe(200);
    expect(decided.body.status).toBe('confirmed');
    const precision = await b.call('GET', '/v1/admin/chat-rules', { token: mod });
    const rule = precision.body.items.find((/** @type {any} */ r) => r.ruleId === 'money_request');
    expect(rule.confirmed).toBeGreaterThanOrEqual(1);
    expect(rule.precision).toBeGreaterThan(0);
  });

  it('a moderator warning reaches the user (in the app, and a push)', async () => {
    const [reporter, target] = [await b.signUp(), await b.signUp()];
    await b.completeProfile(target);
    await b.registerPush(target.token, 'ExponentPushToken[warned-1]');
    const filed = await report(reporter, {
      targetId: target.publicId,
      context: 'profile',
      reason: 'harassment',
    });
    const acted = await b.call('POST', `/v1/admin/reports/${filed.body.reportId}/actions`, {
      token: mod,
      body: { action: 'warn', note: 'Please keep messages respectful.' },
    });
    expect(acted.status).toBe(200);
    const warnings = await b.call('GET', '/v1/me/warnings', { token: target.token });
    expect(warnings.body.items[0].reason).toBe('Please keep messages respectful.');
    await eventually(
      () =>
        b.pushes.find(
          (p) => p.token === 'ExponentPushToken[warned-1]' && p.data.type === 'safety.warning',
        ) ?? null,
      WAIT_MS,
    );
  });

  /** A moderator's face check request on a fresh, complete Path 1 profile. */
  async function requested() {
    const [reporter, target] = [await b.signUp(), await b.signUp()];
    // Profile photos without a face (plain generated images): never a reason to fail.
    await b.completeProfile(target);
    const filed = await report(reporter, {
      targetId: target.publicId,
      context: 'profile',
      reason: 'fake_profile',
    });
    const acted = await b.call('POST', `/v1/admin/reports/${filed.body.reportId}/actions`, {
      token: mod,
      body: { action: 'request_verification', note: 'Photos may not be theirs.' },
    });
    expect(acted.status).toBe(200);
    return target;
  }

  /** @param {any} user @param {'pass' | 'spoof' | 'other_face'} simulate */
  async function faceCheck(user, simulate) {
    const started = await b.call('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(started.status).toBe(201);
    const done = await b.call(
      'POST',
      `/v1/verification/face-check/${started.body.faceCheckId}/result`,
      { token: user.token, body: { simulate } },
    );
    return { faceCheckId: started.body.faceCheckId, result: done.body };
  }

  /** @param {any} user */
  const consent = (user) =>
    b.call('POST', '/v1/me/consents/biometric', {
      token: user.token,
      body: { noticeVersion: '2026-12-draft-3' },
    });

  /** @param {any} user */
  const inReview = async (user) => {
    const listed = await b.call('GET', '/v1/admin/verification-requests?status=in_review', {
      token: mod,
    });
    expect(listed.status).toBe(200);
    return listed.body.items.find((/** @type {any} */ r) => r.userId === user.publicId);
  };

  it('Path 1: a requested face check is never compared with the profile photos; a moderator passes it by eye', async () => {
    const target = await requested();
    expect((await profileOf(target.id)).hidden_reasons).toContain('verification_request');
    const mine = await b.call('GET', '/v1/me/verification-request', { token: target.token });
    expect(mine.body.request).toMatchObject({ status: 'open' });

    // Biometric consent first (recorded separately), then the face check.
    const noConsent = await b.call('POST', '/v1/verification/face-check', {
      token: target.token,
      body: {},
    });
    expect(noConsent.status).toBe(409);
    expect(noConsent.body.error.code).toBe('VERIFICATION_STEP_MISSING');
    expect((await consent(target)).status).toBe(200);
    const comparesBefore = b.faceCompares.length;
    const { faceCheckId, result } = await faceCheck(target, 'pass');
    expect(result.status).toBe('passed');
    // No automatic comparison at all, so photos without a face cannot fail it.
    expect(b.faceCompares.length).toBe(comparesBefore);
    const [check] = await b.infra
      .admin`SELECT similarity, frame_key FROM safety.face_checks WHERE id = ${faceCheckId}`;
    expect(check.similarity).toBeNull();

    // Waiting for a moderator: the profile stays hidden; another check cannot be started.
    const after = await b.call('GET', '/v1/me/verification-request', { token: target.token });
    expect(after.body.request.status).toBe('in_review');
    expect((await profileOf(target.id)).hidden_reasons).toContain('verification_request');
    const again = await b.call('POST', '/v1/verification/face-check', {
      token: target.token,
      body: {},
    });
    expect(again.status).toBe(409);

    // The moderator sees the sealed best frame next to the profile photos.
    const row = await inReview(target);
    expect(row).toMatchObject({
      status: 'in_review',
      matchPath: 'path1',
      images: ['liveness'],
      possibleBanEvasion: false,
    });
    expect(row.profilePhotoUrls).toHaveLength(2);
    const image = await b.call('GET', `/v1/admin/verification-requests/${row.requestId}/image`, {
      token: mod,
    });
    expect(image.status).toBe(200);
    expect(image.body.contentType).toMatch(/^image\//);
    const logged = await b.infra.admin`SELECT purpose, actor_type FROM platform.pii_access_log
      WHERE subject_id = ${target.id} AND actor_type = 'staff'`;
    expect(logged).toEqual([{ purpose: 'verification_review', actor_type: 'staff' }]);

    // Pass by eye: the hide is lifted, the frame deleted, the decision audited.
    const noNote = await b.call(
      'POST',
      `/v1/admin/verification-requests/${row.requestId}/decision`,
      { token: mod, body: { decision: 'pass' } },
    );
    expect(noNote.status).toBe(400);
    const passed = await b.call(
      'POST',
      `/v1/admin/verification-requests/${row.requestId}/decision`,
      { token: mod, body: { decision: 'pass', note: 'Same person as in the photos.' } },
    );
    expect(passed.status).toBe(200);
    expect(passed.body).toMatchObject({ status: 'passed', images: [] });
    expect((await profileOf(target.id)).hidden_reasons ?? []).not.toContain('verification_request');
    const [stored] = await b.infra.admin`SELECT status, frame_key, decision_note, match_path
      FROM safety.verification_requests WHERE id = ${row.requestId}`;
    expect(stored).toMatchObject({
      status: 'passed',
      frame_key: null,
      decision_note: 'Same person as in the photos.',
      match_path: 'path1',
    });
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT 1 FROM admin.audit_log
        WHERE action = 'verification.request_passed' AND target_id = ${row.requestId}`;
      return rows.length === 1 || null;
    }, WAIT_MS);
    const twice = await b.call(
      'POST',
      `/v1/admin/verification-requests/${row.requestId}/decision`,
      { token: mod, body: { decision: 'fail', note: 'x' } },
    );
    expect(twice.status).toBe(409);
  }, 60_000);

  it('Path 1: a different face still reaches the moderator (no automatic match); failing keeps the profile hidden', async () => {
    const target = await requested();
    expect((await consent(target)).status).toBe(200);
    const { result } = await faceCheck(target, 'other_face');
    expect(result.status).toBe('passed'); // liveness passed; only a person compares faces
    const row = await inReview(target);
    const failed = await b.call(
      'POST',
      `/v1/admin/verification-requests/${row.requestId}/decision`,
      { token: mod, body: { decision: 'fail', note: 'Not the person in the photos.' } },
    );
    expect(failed.body.status).toBe('failed');
    const mine = await b.call('GET', '/v1/me/verification-request', { token: target.token });
    expect(mine.body.request.status).toBe('failed');
    expect((await profileOf(target.id)).hidden_reasons).toContain('verification_request');
    // A failed liveness (a spoof) never reaches the moderator.
    const other = await requested();
    await consent(other);
    expect((await faceCheck(other, 'spoof')).result.status).toBe('failed');
    expect(await inReview(other)).toBeUndefined();
  }, 60_000);

  it('a face check request whose face matches a banned account needs the written override to pass', async () => {
    const target = await requested();
    await consent(target);
    const { faceCheckId } = await faceCheck(target, 'pass');
    // The face search found a banned account (set here: the dev search matches exact bytes).
    const bannedUser = await b.signUp();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: bannedUser.publicId, reason: 'Repeated harassment.' },
    });
    expect(ban.status).toBe(201);
    await b.infra.admin`UPDATE safety.face_checks SET dedupe_hits = ${b.infra.admin.json([
      { userId: bannedUser.id, similarity: 99.5, banned: true },
    ])} WHERE id = ${faceCheckId}`;
    const row = await inReview(target);
    expect(row.possibleBanEvasion).toBe(true);
    const decide = (/** @type {Record<string, unknown>} */ body) =>
      b.call('POST', `/v1/admin/verification-requests/${row.requestId}/decision`, {
        token: mod,
        body,
      });
    const plain = await decide({ decision: 'pass', note: 'Looks like them.' });
    expect(plain.status).toBe(409);
    expect(plain.body.error.code).toBe('BAN_EVASION_OVERRIDE_REQUIRED');
    const allowed = await decide({
      decision: 'pass',
      note: 'Not the banned person: different face shape; checked both.',
      overrideBanEvasion: true,
    });
    expect(allowed.body.status).toBe('passed');
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT details FROM admin.audit_log
        WHERE action = 'verification.request_passed_ban_evasion_override'
          AND target_id = ${row.requestId}`;
      return rows.length === 1 ? rows : null;
    }, WAIT_MS);
  }, 60_000);

  it('a banned student appeals once with the appeal-only token; overturning lifts the ban', async () => {
    const user = await b.signUp();
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: user.publicId, reason: 'harassment' },
    });
    expect(ban.status).toBe(201);
    await eventually(async () => {
      const [u] = await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`;
      return u.status === 'banned' ? u : null;
    }, WAIT_MS);
    await b.call('POST', '/v1/auth/otp', {
      body: { email: user.email, turnstileToken: 'dev' },
    });
    const code = b.mail.filter((m) => m.to === user.email.toLowerCase()).at(-1)?.code;
    const refused = await b.call('POST', '/v1/auth/verify', {
      body: { email: user.email, code, device: { platform: 'ios' } },
    });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('ACCOUNT_BANNED');
    const token = refused.body.error.details.appealToken;
    expect(typeof token).toBe('string');

    // The token works for the appeal only, never as a session.
    const asSession = await b.call('GET', '/v1/me/profile', { token });
    expect(asSession.status).toBe(401);
    const none = await b.call('POST', '/v1/appeals/status', { body: { token } });
    expect(none.body).toEqual({ status: 'none', decidedAt: null });
    const appeal = await b.call('POST', '/v1/appeals', {
      body: { token, statement: 'This was someone else using my phone. Please look again.' },
    });
    expect(appeal.status).toBe(201);
    const twice = await b.call('POST', '/v1/appeals', {
      body: { token, statement: 'Second try at an appeal for the same ban.' },
    });
    expect(twice.body.error.code).toBe('APPEAL_EXISTS');
    const bad = await b.call('POST', '/v1/appeals/status', { body: { token: 'x'.repeat(43) } });
    expect(bad.body.error.code).toBe('SECURITY_LINK_INVALID');

    const queue = await b.call('GET', '/v1/admin/appeals', { token: mod });
    const listed = queue.body.items.find(
      (/** @type {any} */ a) => a.appealId === appeal.body.appealId,
    );
    expect(listed).toMatchObject({ userId: user.publicId, banReason: 'harassment' });
    const decided = await b.call('POST', `/v1/admin/appeals/${appeal.body.appealId}/decision`, {
      token: adminToken,
      body: { decision: 'overturned', note: 'Phone was shared.' },
    });
    expect(decided.status).toBe(200);
    expect(decided.body.status).toBe('overturned');
    const status = await b.call('POST', '/v1/appeals/status', { body: { token } });
    expect(status.body.status).toBe('overturned');
    await eventually(async () => {
      const [u] = await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`;
      return u.status === 'active' ? u : null;
    }, WAIT_MS);
  });

  it('a member downloads their conversation (disabled messages left out); others cannot', async () => {
    const [asha, kabir, stranger] = [await b.signUp(), await b.signUp(), await b.signUp()];
    const conversationId = await b.match(asha, kabir);
    const socket = await b.socket(kabir.token);
    await send(socket, conversationId, 'hi there');
    const hidden = await send(socket, conversationId, 'this one is disabled');
    socket.close();
    await b.infra.admin`UPDATE chat.messages SET disabled_at = now()
      WHERE conversation_id = ${conversationId} AND seq = ${hidden}`;
    const res = await b.call('GET', `/v1/me/conversations/${conversationId}/export`, {
      token: asha.token,
    });
    expect(res.status).toBe(200);
    expect(res.body.messages.map((/** @type {any} */ m) => [m.from, m.body])).toEqual([
      ['them', 'hi there'],
    ]);
    const denied = await b.call('GET', `/v1/me/conversations/${conversationId}/export`, {
      token: stranger.token,
    });
    expect([403, 404]).toContain(denied.status);
  });
});
