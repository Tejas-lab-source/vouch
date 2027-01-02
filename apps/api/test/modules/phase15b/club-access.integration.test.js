// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, WAIT_MS } from '../phase10/harness.js';

export const OTHER_COLLEGE = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e70';
export const OTHER_DOMAIN = 'southfield.example.edu';
export const GUIDELINES = '2026-12-draft';

/**
 * Phase 15B, Stage 1 (ADR 0043): club access. Who may ask, the request with its sealed proof
 * and faculty coordinator, the staff decision (which creates a new club), the poster limit,
 * and every way access ends.
 */
describe('club access (Phase 15B, Stage 1)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let adminToken;
  /** @type {any} */
  let media;

  beforeAll(async () => {
    b = await startBackend({ CLUB_MAX_POSTERS: '3' });
    await b.infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      SELECT ${OTHER_COLLEGE}, 'Southfield College', ${[OTHER_DOMAIN]}, cluster_id, 'Mumbai'
      FROM platform.colleges LIMIT 1`;
    mod = await (await b.createStaff('moderator')).login();
    adminToken = await (await b.createStaff('admin')).login();
    media = b.app.boot.apis.get('media');
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {'club_proof' | 'club_logo'} purpose */
  async function upload(user, purpose) {
    const bytes = await jpegWithGps({ width: 500, height: 400 });
    const created = await b.call('POST', '/v1/club-access/uploads', {
      token: user.token,
      body: { purpose, file: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status).toBe(201);
    const put = await fetch(created.body.url, {
      method: 'PUT',
      headers: created.body.headers,
      body: bytes,
    });
    expect(put.status).toBe(200);
    await b.call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, {
      token: user.token,
      body: {},
    });
    return { uploadId: /** @type {string} */ (created.body.uploadId), bytes };
  }

  /** @param {any} user @param {Record<string, unknown>} target @param {Record<string, unknown>} [extra] */
  const ask = (user, target, extra = {}) =>
    b.call('POST', '/v1/club-access/requests', {
      token: user.token,
      body: {
        ...target,
        roleInClub: 'Secretary',
        clubLink: 'https://www.instagram.com/northfield.debate',
        coordinatorName: 'Prof. Rao',
        coordinatorEmail: 'rao@northfield.example.edu',
        guidelinesVersion: GUIDELINES,
        turnstileToken: 'dev',
        ...extra,
      },
    });

  /** @param {string} requestId @param {'approve' | 'reject'} decision @param {string} [token] */
  const decide = (requestId, decision, token = mod) =>
    b.call('POST', `/v1/admin/club-requests/${requestId}/decision`, {
      token,
      body: { decision, reason: decision === 'approve' ? 'Checked the club page.' : 'No proof.' },
    });

  /** A new club approved for `user`; returns its id. @param {any} user @param {string} name */
  async function approvedClub(user, name) {
    const asked = await ask(user, { proposed: { name, category: 'debate', about: 'We debate.' } });
    expect(asked.status).toBe(201);
    const decided = await decide(asked.body.requestId, 'approve');
    expect(decided.status).toBe(200);
    const mine = await b.call('GET', '/v1/me/club-access', { token: user.token });
    return /** @type {string} */ (mine.body.grants[0].club.clubId);
  }

  it('a new club with a proof and a faculty coordinator: sealed, seen by staff (logged), approved with a reason', async () => {
    const student = await b.signUp();
    await b.registerPush(student.token, 'ExponentPushToken[club-1]');
    await b.optInPush(student.token, { pushUpdates: true });
    const proof = await upload(student, 'club_proof');
    const asked = await ask(
      student,
      { proposed: { name: 'The Debate Society', category: 'debate', about: 'Weekly debates.' } },
      { proofUploadId: proof.uploadId },
    );
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({
      kind: 'new',
      status: 'pending',
      club: { clubId: null, name: 'The Debate Society' },
    });
    // Sealed at rest: the coordinator is not readable, the proof is encrypted and the plain
    // upload is gone.
    const [row] = await b.infra.admin`SELECT coordinator_enc, proof_key FROM clubs.access_requests
      WHERE id = ${asked.body.requestId}`;
    expect(row.coordinator_enc.toString('utf8')).not.toContain('rao@');
    const stored = await b.storage.read(row.proof_key, 20_000_000);
    expect(stored.includes(proof.bytes.subarray(200, 240))).toBe(false);
    expect(await b.storage.head(`verification/club-proof/${proof.uploadId}`)).toBeNull();
    // One open request at a time.
    const again = await ask(student, { proposed: { name: 'Chess', category: 'other' } });
    expect(again.body.error.code).toBe('CLUB_REQUEST_OPEN');

    // Staff see the request (the requester's public id), then open the evidence (logged).
    const queue = await b.call('GET', '/v1/admin/club-requests', { token: mod });
    const listed = queue.body.items.find(
      (/** @type {any} */ r) => r.requestId === asked.body.requestId,
    );
    expect(listed).toMatchObject({
      userId: student.publicId,
      collegeName: 'Northfield Institute',
      hasProof: true,
      hasCoordinator: true,
      clubLink: { host: 'www.instagram.com' },
    });
    const evidence = await b.call(
      'GET',
      `/v1/admin/club-requests/${asked.body.requestId}/evidence`,
      { token: mod },
    );
    expect(evidence.body.coordinator).toEqual({
      name: 'Prof. Rao',
      email: 'rao@northfield.example.edu',
    });
    expect(Buffer.from(evidence.body.proof.base64, 'base64').equals(proof.bytes)).toBe(true);
    const logged = await b.infra
      .admin`SELECT data_kind, purpose, actor_type FROM platform.pii_access_log
      WHERE reference = ${asked.body.requestId}`;
    expect(logged.map((l) => l.data_kind).sort()).toEqual(['club.coordinator', 'club.proof']);
    expect(logged.every((l) => l.purpose === 'club_review' && l.actor_type === 'staff')).toBe(true);

    // Approve: the club is created; the student gets a grant, a push and an email.
    const approved = await decide(asked.body.requestId, 'approve');
    expect(approved.body).toMatchObject({
      status: 'approved',
      decisionReason: 'Checked the club page.',
    });
    const mine = await b.call('GET', '/v1/me/club-access', { token: student.token });
    expect(mine.body.grants).toHaveLength(1);
    expect(mine.body.grants[0].club).toMatchObject({
      name: 'The Debate Society',
      collegeName: 'Northfield Institute',
      official: false,
    });
    expect(mine.body.requests[0]).toMatchObject({
      status: 'approved',
      decisionReason: 'Checked the club page.',
    });
    await eventually(
      () =>
        b.pushes.find(
          (p) => p.token === 'ExponentPushToken[club-1]' && p.data.type === 'club.access_decided',
        ) ?? null,
      WAIT_MS,
    );
    await eventually(
      () => b.notices.find((n) => n.subject === 'Your Vouch club access was approved') ?? null,
      WAIT_MS,
    );
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT 1 FROM admin.audit_log
        WHERE action = 'club.request_approved' AND target_id = ${asked.body.requestId}`;
      return rows.length === 1 || null;
    }, WAIT_MS);
    // A club page names the club, never the poster.
    const page = await b.call('GET', `/v1/clubs/${mine.body.grants[0].club.clubId}`, {
      token: (await b.signUp()).token,
    });
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.body)).not.toContain(student.publicId);
  }, 60_000);

  it('only students of the club’s college; at most 3 posters; a rejection carries its reason', async () => {
    const founder = await b.signUp();
    const clubId = await approvedClub(founder, 'Music Circle');
    const outsider = await b.signUp({ email: `out-${Date.now()}@${OTHER_DOMAIN}` });
    const refused = await ask(outsider, { clubId });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('CLUB_WRONG_COLLEGE');
    // Their own college's club list does not include it.
    const list = await b.call('GET', '/v1/clubs?limit=50', { token: outsider.token });
    expect(list.body.items.map((/** @type {any} */ c) => c.clubId)).not.toContain(clubId);

    for (let i = 0; i < 2; i += 1) {
      const member = await b.signUp();
      const asked = await ask(member, { clubId });
      expect(asked.status).toBe(201);
      expect((await decide(asked.body.requestId, 'approve')).status).toBe(200);
    }
    const fourth = await b.signUp();
    const full = await ask(fourth, { clubId });
    expect(full.body.error.code).toBe('CLUB_POSTERS_FULL');

    const other = await b.signUp();
    const asked = await ask(other, { proposed: { name: 'Robotics', category: 'tech' } });
    const rejected = await decide(asked.body.requestId, 'reject');
    expect(rejected.body).toMatchObject({ status: 'rejected', decisionReason: 'No proof.' });
    const mine = await b.call('GET', '/v1/me/club-access', { token: other.token });
    expect(mine.body.requests[0]).toMatchObject({
      status: 'rejected',
      decisionReason: 'No proof.',
    });
    expect(mine.body.grants).toEqual([]);
  }, 60_000);

  it('refuses http links, shorteners, an old guidelines version and a failed bot check', async () => {
    const student = await b.signUp();
    const http = await ask(
      student,
      { proposed: { name: 'Art', category: 'cultural' } },
      {
        clubLink: 'http://instagram.com/art',
      },
    );
    expect(http.status).toBe(400);
    const short = await ask(
      student,
      { proposed: { name: 'Art', category: 'cultural' } },
      {
        clubLink: 'https://bit.ly/art-club',
      },
    );
    expect(short.body.error.code).toBe('LINK_NOT_ALLOWED');
    const old = await ask(
      student,
      { proposed: { name: 'Art', category: 'cultural' } },
      {
        guidelinesVersion: '2020-01',
      },
    );
    expect(old.body.error.code).toBe('CONFLICT');
    const bot = await ask(
      student,
      { proposed: { name: 'Art', category: 'cultural' } },
      {
        turnstileToken: 'bad-captcha',
      },
    );
    expect(bot.body.error.code).toBe('CAPTCHA_FAILED');
  }, 60_000);

  it('access ends on a ban, a lapsed graduation, deletion, expiry (with a reminder first) and an admin revoke', async () => {
    const users = await Promise.all([1, 2, 3, 4, 5].map(() => b.signUp()));
    const clubs = [];
    for (const [i, user] of users.entries())
      clubs.push(await approvedClub(user, `Club ${i} ${Date.now()}`));
    /** @param {any} user */
    const grantsOf = async (user) =>
      b.infra.admin`SELECT end_reason FROM clubs.grants WHERE user_id = ${user.id}`;

    // Ban.
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: users[0]?.publicId, reason: 'Spam' },
    });
    expect(ban.status).toBe(201);
    await eventually(
      async () => ((await grantsOf(users[0]))[0]?.end_reason === 'banned' ? true : null),
      WAIT_MS,
    );

    // Graduation lapsed, and account deletion (events as identity emits them).
    const now = new Date().toISOString();
    await b.infra.admin`INSERT INTO platform.outbox (name, version, payload) VALUES
      ('user.graduation_changed.v1', 1, ${b.infra.admin.json({ userId: users[1]?.id, status: 'lapsed', gradYear: 2024, changedAt: now })}),
      ('user.deleted.v1', 1, ${b.infra.admin.json({ userId: users[2]?.id, deletedAt: now, eraseBy: now })})`;
    await eventually(
      async () => ((await grantsOf(users[1]))[0]?.end_reason === 'graduation' ? true : null),
      WAIT_MS,
    );
    await eventually(
      async () => ((await grantsOf(users[2]))[0]?.end_reason === 'deleted' ? true : null),
      WAIT_MS,
    );
    // Deletion drops the evidence at once; the request behind the grant stays as its record.
    const kept = await b.infra.admin`SELECT coordinator_enc, proof_key FROM clubs.access_requests
      WHERE user_id = ${users[2]?.id}`;
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ coordinator_enc: null, proof_key: null });

    // A reminder 30 days before, then expiry after 12 months (the daily tick).
    await b.registerPush(/** @type {any} */ (users[3]).token, 'ExponentPushToken[club-expiring]');
    await b.optInPush(/** @type {any} */ (users[3]).token, { pushUpdates: true });
    await b.infra.admin`UPDATE clubs.grants SET expires_at = now() + interval '10 days'
      WHERE user_id = ${users[3]?.id}`;
    const runTick = () => b.app.platform.jobs.add('clubs.tick', {});
    await runTick();
    await eventually(
      () => b.pushes.find((p) => p.token === 'ExponentPushToken[club-expiring]') ?? null,
      WAIT_MS,
    );
    const renewal = await b.call('GET', '/v1/me/club-access', { token: users[3]?.token });
    expect(renewal.body.grants[0].renewable).toBe(true);
    await b.infra.admin`UPDATE clubs.grants SET starts_at = now() - interval '2 days',
      expires_at = now() - interval '1 minute' WHERE user_id = ${users[3]?.id}`;
    await runTick();
    await eventually(
      async () => ((await grantsOf(users[3]))[0]?.end_reason === 'expired' ? true : null),
      WAIT_MS,
    );

    // Admin revoke (audited).
    const posters = await b.call('GET', `/v1/admin/club-posters?clubId=${clubs[4]}`, {
      token: adminToken,
    });
    const grantId = posters.body.items[0].grantId;
    expect(posters.body.items[0].userId).toBe(users[4]?.publicId);
    const modTry = await b.call('POST', `/v1/admin/club-posters/${grantId}/revoke`, {
      token: mod,
      body: { note: 'x' },
    });
    expect(modTry.status).toBe(403);
    const revoked = await b.call('POST', `/v1/admin/club-posters/${grantId}/revoke`, {
      token: adminToken,
      body: { note: 'Left the club.' },
    });
    expect(revoked.body).toEqual({ revoked: true });
    expect((await grantsOf(users[4]))[0]?.end_reason).toBe('revoked');
  }, 60_000);

  it('proofs and coordinator details are deleted after the retention period', async () => {
    const student = await b.signUp();
    const proof = await upload(student, 'club_proof');
    const asked = await ask(
      student,
      { proposed: { name: `Drama ${Date.now()}`, category: 'drama' } },
      {
        proofUploadId: proof.uploadId,
      },
    );
    await decide(asked.body.requestId, 'reject');
    const [before] = await b.infra
      .admin`SELECT proof_key FROM clubs.access_requests WHERE id = ${asked.body.requestId}`;
    await b.infra
      .admin`UPDATE clubs.access_requests SET purge_evidence_after = now() - interval '1 minute'
      WHERE id = ${asked.body.requestId}`;
    await b.app.platform.jobs.add('clubs.tick', {});
    await eventually(async () => {
      const [after] = await b.infra.admin`SELECT proof_key, coordinator_enc
        FROM clubs.access_requests WHERE id = ${asked.body.requestId}`;
      return after.proof_key === null && after.coordinator_enc === null ? after : null;
    }, WAIT_MS);
    expect(await b.storage.head(before.proof_key)).toBeNull();
    expect(media).toBeTruthy();
  }, 60_000);
});
