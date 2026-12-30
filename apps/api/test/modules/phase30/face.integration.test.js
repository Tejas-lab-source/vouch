// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { COLLEGE_ID, startBackend, WAIT_MS, FACE_NOTICE } from '../phase10/harness.js';

/**
 * Phase 30, Stage 3 (ADR 0140): the face sign-up after the account exists. Reference photo →
 * live face check → automatic activation (a versioned event through the outbox) or a manual
 * review for a possible duplicate, a banned face, an estimated minor or no age estimate (owner
 * decision D3, correction A5). Provider errors do not use up the 3 attempts but count towards
 * the 10 sessions a day. Dev face provider throughout.
 */
describe('Face sign-up: face check and activation (Phase 30)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let moderator;
  /** @type {string} */
  let adminToken;
  let width = 500;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
      RATE_LIMIT_OTP_IP_HOUR: '1000',
      RATE_LIMIT_VERIFY_IP_15M: '1000',
    });
    moderator = await (await b.createStaff('moderator')).login();
    adminToken = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A different face each call (the dev provider compares bytes). */
  const newFace = () => jpegWithGps({ width: ++width, height: 800 });

  /** Sends the image to its API target (ADR 0146). @param {string} token @param {any} target @param {Buffer} bytes */
  const put = async (token, target, bytes) => {
    const res = await b.sendImage(token, target, bytes);
    expect(res.status).toBe(200);
  };

  /** @param {any} user @param {Buffer} bytes */
  async function referencePhoto(user, bytes) {
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    expect(created.status).toBe(201);
    await put(user.token, created.body.photo, bytes);
    const stored = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);
  }

  /** @param {any} user */
  const start = (user) =>
    b.call('POST', '/v1/verification/face-check', { token: user.token, body: {} });

  /** @param {any} user @param {'pass' | 'spoof' | 'other_face' | 'minor' | 'no_age'} simulate */
  async function faceCheck(user, simulate) {
    const started = await start(user);
    expect(started.status).toBe(201);
    const result = await b.call(
      'POST',
      `/v1/verification/face-check/${started.body.faceCheckId}/result`,
      { token: user.token, body: { simulate } },
    );
    expect(result.status).toBe(200);
    return { id: /** @type {string} */ (started.body.faceCheckId), result: result.body };
  }

  /** A face sign-up with its reference photo, ready for the live check. @param {Buffer} [face] */
  async function ready(face) {
    const user = await b.signUpFace();
    expect(user.status).toBe('pending_review');
    const bytes = face ?? (await newFace());
    await referencePhoto(user, bytes);
    return { ...user, face: bytes };
  }

  /** @param {string} id */
  const accountOf = async (id) =>
    (
      await b.infra.admin`SELECT status, verification_method FROM identity.users WHERE id = ${id}`
    )[0];

  /** @param {string} id */
  const activated = (id) =>
    eventually(async () => ((await accountOf(id)).status === 'active' ? true : null), WAIT_MS);

  /** @param {any} user */
  const status = async (user) =>
    (await b.call('GET', '/v1/verification/status', { token: user.token })).body;

  /** @param {string} publicId */
  async function reviewOf(publicId) {
    const queue = await b.call('GET', '/v1/admin/verification-reviews?limit=50', {
      token: moderator,
    });
    if (!queue.body.items) throw new Error(JSON.stringify(queue.body));
    return queue.body.items.find((/** @type {any} */ r) => r.userId === publicId) ?? null;
  }

  /** @param {any} user */
  async function approvedFace(user) {
    const pass = await faceCheck(user, 'pass');
    expect(pass.result).toMatchObject({ status: 'passed' });
    await activated(user.id);
    // The client refreshes its token once the account is active (the old one says pending).
    const refreshed = await b.call('POST', '/v1/auth/refresh', {
      body: { refreshToken: user.refreshToken },
    });
    expect(refreshed.status).toBe(200);
    user.token = refreshed.body.tokens.accessToken;
    user.refreshToken = refreshed.body.tokens.refreshToken;
    return pass;
  }

  it('a live check that matches activates the account once, stays method face, and indexes the face', async () => {
    const user = await ready();
    const pass = await approvedFace(user);
    expect(await accountOf(user.id)).toEqual({ status: 'active', verification_method: 'face' });

    // Through the outbox with the new versioned event, never a faked verification decision.
    const events = await b.infra.admin`SELECT name FROM platform.outbox
      WHERE payload->>'userId' = ${user.id} AND name LIKE 'verification.%'`;
    expect(events.map((/** @type {any} */ e) => e.name)).toEqual(['verification.face_passed.v1']);

    // The check row is the record of the automatic decision; the frame is gone, the template exists.
    const [check] = await b.infra.admin`SELECT decision, review_reason, frame_key
      FROM safety.face_checks WHERE id = ${pass.id}`;
    expect(check).toEqual({ decision: 'auto_approved', review_reason: null, frame_key: null });
    await eventually(async () => {
      const rows = await b.infra
        .admin`SELECT 1 FROM safety.face_templates WHERE user_id = ${user.id}`;
      return rows.length === 1 ? rows : null;
    }, WAIT_MS);
    expect(await reviewOf(user.publicId)).toBeNull();

    // A replayed result answers the stored outcome and emits nothing more.
    const again = await b.call('POST', `/v1/verification/face-check/${pass.id}/result`, {
      token: user.token,
      body: { simulate: 'pass' },
    });
    expect(again.body.status).toBe('passed');
    const after = await b.infra.admin`SELECT count(*)::int AS n FROM platform.outbox
      WHERE payload->>'userId' = ${user.id} AND name = 'verification.face_passed.v1'`;
    expect(after[0].n).toBe(1);

    // A refreshed token says active; the status reads passed.
    expect((await status(user)).accountCheck).toBe('passed');
  });

  it('a spoof or another face fails, uses an attempt and never activates', async () => {
    const user = await ready();
    const spoof = await faceCheck(user, 'spoof');
    expect(spoof.result).toEqual({ status: 'failed', attemptsLeftToday: 2 });
    const other = await faceCheck(user, 'other_face');
    expect(other.result).toEqual({ status: 'failed', attemptsLeftToday: 1 });
    expect((await accountOf(user.id)).status).toBe('pending_review');
    const outbox = await b.infra.admin`SELECT 1 FROM platform.outbox
      WHERE payload->>'userId' = ${user.id} AND name = 'verification.face_passed.v1'`;
    expect(outbox).toHaveLength(0);
  });

  it('a possible duplicate is held for a person with a neutral status; approval activates it', async () => {
    const first = await ready();
    await approvedFace(first);
    const twin = await ready(first.face);
    const held = await faceCheck(twin, 'pass');
    expect(held.result).toMatchObject({ status: 'passed' });
    expect((await accountOf(twin.id)).status).toBe('pending_review');
    const mine = await status(twin);
    expect(mine.accountCheck).toBe('checking');
    // The reason never reaches the user.
    expect(JSON.stringify(mine)).not.toMatch(/duplicate|banned|age/i);

    const review = await reviewOf(twin.publicId);
    expect(review).toMatchObject({
      path: 'face',
      reviewReason: 'duplicate',
      possibleBanEvasion: false,
      possibleDuplicates: [{ userId: first.publicId, banned: false }],
    });
    expect(review.images).toContain('liveness');

    // No new check while a person is looking.
    const blocked = await start(twin);
    expect(blocked.status).toBe(409);

    const decided = await b.call(
      'POST',
      `/v1/admin/verification-reviews/${review.reviewId}/decision`,
      { token: moderator, body: { decision: 'approve' } },
    );
    expect(decided.status).toBe(200);
    await activated(twin.id);
    expect((await accountOf(twin.id)).verification_method).toBe('face');
  });

  it('a banned face is held as banned_face; approval still needs the written override', async () => {
    const banned = await ready();
    await approvedFace(banned);
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: banned.publicId, reason: 'Harassment after warnings.' },
    });
    expect(ban.status).toBe(201);

    const again = await ready(banned.face);
    expect((await faceCheck(again, 'pass')).result.status).toBe('passed');
    expect((await accountOf(again.id)).status).toBe('pending_review');
    const review = await reviewOf(again.publicId);
    expect(review).toMatchObject({ reviewReason: 'banned_face', possibleBanEvasion: true });
    const plain = await b.call(
      'POST',
      `/v1/admin/verification-reviews/${review.reviewId}/decision`,
      { token: moderator, body: { decision: 'approve' } },
    );
    expect(plain.body.error.code).toBe('BAN_EVASION_OVERRIDE_REQUIRED');
    expect((await accountOf(again.id)).status).toBe('pending_review');
  });

  it('an estimated minor is held as under_age, never activated or refused automatically', async () => {
    const user = await ready();
    expect((await faceCheck(user, 'minor')).result.status).toBe('passed');
    expect((await accountOf(user.id)).status).toBe('pending_review');
    const review = await reviewOf(user.publicId);
    expect(review).toMatchObject({ path: 'face', reviewReason: 'under_age' });
    const mine = await status(user);
    expect(mine.accountCheck).toBe('checking');
    expect(JSON.stringify(mine)).not.toMatch(/age/i);
  });

  it('no age estimate is a provider error first (no attempt used), then a manual review (A5)', async () => {
    const user = await ready();
    const first = await faceCheck(user, 'no_age');
    expect(first.result).toEqual({ status: 'failed', attemptsLeftToday: 3 });
    const [row] = await b.infra.admin`SELECT status, failure, frame_key FROM safety.face_checks
      WHERE id = ${first.id}`;
    expect(row).toEqual({ status: 'failed', failure: 'provider', frame_key: null });
    expect((await accountOf(user.id)).status).toBe('pending_review');

    const second = await faceCheck(user, 'no_age');
    expect(second.result.status).toBe('passed');
    expect((await accountOf(user.id)).status).toBe('pending_review');
    expect(await reviewOf(user.publicId)).toMatchObject({ reviewReason: 'age_unavailable' });
  });

  it('provider errors keep the 3 attempts but count towards 10 sessions a day', async () => {
    const user = await ready();
    for (let i = 0; i < 9; i += 1) {
      await b.infra.admin`INSERT INTO safety.face_checks (id, user_id, session_id, status, failure)
        VALUES (gen_random_uuid(), ${user.id}, ${`provider-${user.id}-${i}`}, 'failed', 'provider')`;
    }
    expect((await status(user)).faceChecksLeftToday).toBe(3);
    const tenth = await faceCheck(user, 'spoof');
    expect(tenth.result).toEqual({ status: 'failed', attemptsLeftToday: 0 });
    const capped = await start(user);
    expect(capped.body.error.code).toBe('FACE_CHECK_LIMIT');
  });

  it('a face account that withdraws biometric consent goes back to pending review', async () => {
    const user = await ready();
    await approvedFace(user);
    const withdrawn = await b.call('DELETE', '/v1/me/consents/biometric', { token: user.token });
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body).toMatchObject({ biometricConsent: false, reverify: true });
    await eventually(
      async () => ((await accountOf(user.id)).status === 'pending_review' ? true : null),
      WAIT_MS,
    );
  });

  it('an unbanned face account redoes the live check (owner decision 8)', async () => {
    const user = await ready();
    await approvedFace(user);
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminToken,
      body: { userId: user.publicId, reason: 'Spam links in chats.' },
    });
    expect(ban.status).toBe(201);
    await eventually(
      async () => ((await accountOf(user.id)).status === 'banned' ? true : null),
      WAIT_MS,
    );
    const lift = await b.call('POST', `/v1/admin/bans/${ban.body.banId}/lift`, {
      token: adminToken,
      body: {},
    });
    expect(lift.status).toBe(200);
    await eventually(
      async () => ((await accountOf(user.id)).status === 'pending_review' ? true : null),
      WAIT_MS,
    );
    const templates = await b.infra
      .admin`SELECT 1 FROM safety.face_templates WHERE user_id = ${user.id}`;
    expect(templates).toHaveLength(0);
  });

  it("a face account's main photo must be its verified face (cover-face rule)", async () => {
    const user = await ready();
    await approvedFace(user);
    b.moderation.verdict = 'approve';
    const first = await b.uploadPhoto(user.token);
    await b.uploadReaches(first, 'approved');
    /** @param {boolean} want */
    const hiddenForFace = (want) =>
      eventually(async () => {
        const [row] = await b.infra
          .admin`SELECT status, hidden_reasons FROM profiles.profiles WHERE user_id = ${user.id}`;
        const has = row?.status === 'hidden' && row.hidden_reasons.includes('face_photo');
        return has === want ? row : null;
      }, WAIT_MS);
    // Another face (the dev provider compares bytes): hidden, with a safe reason and action.
    await hiddenForFace(true);
    const own = await b.call('GET', '/v1/me/profile', { token: user.token });
    expect(own.body.profileState.hidden).toEqual({
      reason: 'use_own_main_photo',
      action: 'add_photos',
    });

    // The main photo now shows the verified face; the next photo change checks it again.
    const [main] = await b.infra.admin`SELECT key_1080 FROM profiles.photos
      WHERE user_id = ${user.id} AND status = 'approved' ORDER BY position LIMIT 1`;
    await b.face.indexFace(await b.storage.read(main.key_1080, 10 * 1024 * 1024), user.id);
    await b.infra.admin`UPDATE profiles.photos SET face_checked_at = now() - interval '2 hours'
      WHERE user_id = ${user.id}`;
    const second = await b.uploadPhoto(user.token);
    await b.uploadReaches(second, 'approved');
    await hiddenForFace(false);
  });

  it('a college-email account is untouched by the face rules', async () => {
    const student = await b.signUp();
    expect(await accountOf(student.id)).toEqual({
      status: 'active',
      verification_method: 'college_email',
    });
    const s = await status(student);
    expect(s.accountCheck).toBeUndefined();
  });
  // --- Stage 4: a face account adds its student ID (ADR 0141, owner correction A3) --------

  /** @param {any} user */
  async function submitId(user) {
    const front = await jpegWithGps({ width: 640, height: 400 + (++width % 50) });
    const back = await jpegWithGps({ width: 641, height: 400 + (width % 50) });
    const created = await b.call('POST', '/v1/verification/id-documents/uploads', {
      token: user.token,
      body: {
        front: { contentType: 'image/jpeg', sizeBytes: front.length },
        back: { contentType: 'image/jpeg', sizeBytes: back.length },
      },
    });
    expect(created.status).toBe(201);
    await put(user.token, created.body.front, front);
    await put(user.token, created.body.back, back);
    const submitted = await b.call('POST', '/v1/verification/id-card', {
      token: user.token,
      body: { submissionId: created.body.submissionId },
    });
    expect(submitted.body).toEqual({ status: 'pending' });
  }

  /** An active face account that took a fresh live check and sent its student ID. */
  async function upgradeSubmitted() {
    const user = await ready();
    await approvedFace(user);
    // The sealed reference photo cannot be replaced to pass the new check.
    const replace = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    });
    expect(replace.status).toBe(403);
    // Stage 6: the apps read the status to pick the step. An active face account has no fresh
    // check yet ("none" → the live check), then one ("passed" → the ID).
    expect(await status(user)).toMatchObject({ accountCheck: 'passed', faceCheck: 'none' });
    const check = await faceCheck(user, 'pass');
    expect(check.result).toMatchObject({ status: 'passed' });
    expect(await status(user)).toMatchObject({ faceCheck: 'passed', idCard: 'none' });
    await submitId(user);
    const review = await reviewOf(user.publicId);
    expect(review).toMatchObject({
      path: 'face_upgrade',
      status: 'pending',
      claimedCollegeId: COLLEGE_ID,
      confirmedCollegeId: null,
      // Stage 5: the admin app shows the college picker for it (no plain Approve).
      confirmCollege: true,
    });
    expect(typeof review.claimedCollegeName).toBe('string');
    return { user, review };
  }

  /** @param {any} user */
  const locked = async (user) =>
    (await b.call('GET', '/v1/club-directory', { token: user.token })).body?.error?.code ===
    'STUDENT_VERIFICATION_REQUIRED';

  /** @param {string} reviewId @param {Record<string, unknown>} body */
  const decide = (reviewId, body) =>
    b.call('POST', `/v1/admin/verification-reviews/${reviewId}/decision`, {
      token: moderator,
      body,
    });

  it('approving a student ID needs the confirmed college; the account becomes id_card and unlocks', async () => {
    const { user, review } = await upgradeSubmitted();
    expect(await locked(user)).toBe(true);

    // The moderator's picker lists the colleges (moderators may read it).
    const colleges = await b.call('GET', '/v1/admin/verification-colleges', { token: moderator });
    expect(colleges.status).toBe(200);
    expect(colleges.body.items.map((/** @type {any} */ c) => c.id)).toContain(COLLEGE_ID);
    expect(
      (await b.call('GET', '/v1/admin/verification-colleges', { token: user.token })).status,
    ).toBe(401);

    const missing = await decide(review.reviewId, { decision: 'approve' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_FAILED');
    expect((await reviewOf(user.publicId)).status).toBe('pending');

    const approved = await decide(review.reviewId, {
      decision: 'approve',
      confirmedCollegeId: COLLEGE_ID,
    });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: 'approved', confirmedCollegeId: COLLEGE_ID });
    await eventually(
      async () => ((await accountOf(user.id)).verification_method === 'id_card' ? true : null),
      WAIT_MS,
    );
    // The server rule unlocks at once; a refreshed token carries the new hint (A2).
    expect(await locked(user)).toBe(false);
    const refreshed = await b.call('POST', '/v1/auth/refresh', {
      body: { refreshToken: user.refreshToken },
    });
    const claims = JSON.parse(
      Buffer.from(refreshed.body.tokens.accessToken.split('.')[1], 'base64url').toString(),
    );
    expect(claims.sv).toBe(true);
    const mine = await b.call('GET', '/v1/me/student-status', {
      token: refreshed.body.tokens.accessToken,
    });
    expect(mine.body).toEqual({
      studentVerified: true,
      verificationMethod: 'id_card',
      action: null,
    });
    // Same college: nothing to correct, so no correction is audited.
    const audit = await b.infra.admin`SELECT action FROM admin.audit_log
      WHERE target_id = ${review.reviewId}`;
    expect(audit.map((r) => r.action)).not.toContain('verification.correct_college');
  });

  it('a different college on the ID is corrected (audited) everywhere before unlocking', async () => {
    const clusterId = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e60';
    const otherCollege = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e61';
    await b.infra.admin`INSERT INTO platform.campus_clusters (id, name, city)
      VALUES (${clusterId}, 'Other', 'Mumbai') ON CONFLICT DO NOTHING`;
    await b.infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      VALUES (${otherCollege}, 'Harbour College', ${['harbour.example.in']}, ${clusterId}, 'Mumbai')
      ON CONFLICT DO NOTHING`;
    const { user, review } = await upgradeSubmitted();

    const approved = await decide(review.reviewId, {
      decision: 'approve',
      confirmedCollegeId: otherCollege,
    });
    expect(approved.status).toBe(200);
    await eventually(async () => {
      const [account] = await b.infra.admin`SELECT college_id, campus_id, verification_method
        FROM identity.users WHERE id = ${user.id}`;
      const [profile] = await b.infra.admin`SELECT college_id, cluster_id
        FROM profiles.profiles WHERE user_id = ${user.id}`;
      return account.verification_method === 'id_card' &&
        account.college_id === otherCollege &&
        account.campus_id === null &&
        profile.college_id === otherCollege &&
        profile.cluster_id === clusterId
        ? true
        : null;
    }, WAIT_MS);
    await eventually(async () => {
      const audit = await b.infra.admin`SELECT action FROM admin.audit_log
        WHERE target_id = ${review.reviewId}`;
      const actions = audit.map((r) => r.action);
      return actions.includes('verification.correct_college') &&
        actions.includes('verification.approve')
        ? true
        : null;
    }, WAIT_MS);
    expect(await locked(user)).toBe(false);
  });

  it('a rejected student ID leaves the account face-verified and locked', async () => {
    const { user, review } = await upgradeSubmitted();
    const rejected = await decide(review.reviewId, {
      decision: 'reject',
      reason: 'The photo is unreadable.',
    });
    expect(rejected.status).toBe(200);
    expect((await accountOf(user.id)).verification_method).toBe('face');
    expect((await accountOf(user.id)).status).toBe('active');
    expect(await locked(user)).toBe(true);
    // The account can try again with a fresh live check.
    expect((await status(user)).idCard).toBe('rejected');
  });

  it('only a face account adds a student ID this way', async () => {
    const student = await b.signUp();
    const created = await b.call('POST', '/v1/verification/id-documents/uploads', {
      token: student.token,
      body: {
        front: { contentType: 'image/jpeg', sizeBytes: 1000 },
        back: { contentType: 'image/jpeg', sizeBytes: 1000 },
      },
    });
    expect(created.status).toBe(403);
  });
});
