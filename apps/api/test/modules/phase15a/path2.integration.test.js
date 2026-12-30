// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import sharp from 'sharp';
import { jpegWithGps } from '../media/images.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 15A, Stage 3 (ADR 0032): Path 2 end to end on the real stack with the dev face
 * provider: personal email → phone OTP → reference photo → live face check (1:1 match and
 * one-face-one-account search) → ID front and back → the moderator's review → ID verified.
 */
describe('Path 2 (Phase 15A)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let adminToken;
  let n = 0;

  beforeAll(async () => {
    b = await startBackend();
    adminToken = await (await b.createStaff('moderator')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** A Path 2 sign-up with a personal email. */
  const signUp = () =>
    b.signUp({
      email: `p2-${++n}-${Date.now()}@personal.example.com`,
      verification: 'id_card',
      collegeId: COLLEGE_ID,
    });

  /** Sends the image to its API target (ADR 0146). @param {string} token @param {any} target @param {Buffer} bytes */
  const put = async (token, target, bytes) => {
    const res = await b.sendImage(token, target, bytes);
    expect(res.status).toBe(200);
  };

  /** @param {any} user @param {string} phone */
  async function verifyPhone(user, phone) {
    const sent = await b.call('POST', '/v1/auth/phone/otp', { token: user.token, body: { phone } });
    expect(sent.status).toBe(200);
    const code = b.sms.at(-1)?.code;
    const done = await b.call('POST', '/v1/auth/phone/verify', {
      token: user.token,
      body: { phone, code },
    });
    expect(done.body).toMatchObject({ phoneVerified: true });
  }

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

  /** @param {any} user @param {'pass' | 'spoof' | 'other_face'} simulate */
  async function faceCheck(user, simulate) {
    const started = await b.call('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(started.status).toBe(201);
    expect(started.body.provider).toBe('dev');
    const result = await b.call(
      'POST',
      `/v1/verification/face-check/${started.body.faceCheckId}/result`,
      { token: user.token, body: { simulate } },
    );
    return { started: started.body, result: result.body };
  }

  /** @param {any} user */
  async function submitId(user) {
    const front = await jpegWithGps({ width: 640, height: 400 });
    const back = await jpegWithGps({ width: 640, height: 401 });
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
    return { front, back };
  }

  const admin = (
    /** @type {string} */ method,
    /** @type {string} */ path,
    /** @type {unknown} */ body = undefined,
  ) => b.call(method, path, { token: adminToken, ...(body ? { body } : {}) });

  it('runs end to end and the moderator sees the evidence, every image view logged', async () => {
    const user = await signUp();
    expect(user.status).toBe('pending_review');
    const status0 = await b.call('GET', '/v1/verification/status', { token: user.token });
    expect(status0.body).toMatchObject({
      phoneVerified: false,
      referencePhoto: false,
      faceCheck: 'none',
    });

    // The steps are enforced in order.
    const early = await b.call('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(early.body.error.code).toBe('VERIFICATION_STEP_MISSING');

    await verifyPhone(user, `98${String(Date.now()).slice(-8)}`);
    const reference = await jpegWithGps({ width: 600, height: 800 });
    await referencePhoto(user, reference);

    // A spoof fails and uses an attempt; a live check of the same person passes.
    const spoof = await faceCheck(user, 'spoof');
    expect(spoof.result).toEqual({ status: 'failed', attemptsLeftToday: 2 });
    const other = await faceCheck(user, 'other_face');
    expect(other.result.status).toBe('failed');
    const live = await faceCheck(user, 'pass');
    expect(live.result).toEqual({ status: 'passed', attemptsLeftToday: 0 });
    // A result is read once: replaying it answers the stored outcome.
    const replay = await b.call(
      'POST',
      `/v1/verification/face-check/${live.started.faceCheckId}/result`,
      { token: user.token, body: { simulate: 'spoof' } },
    );
    expect(replay.body.status).toBe('passed');
    const limited = await b.call('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(limited.body.error.code).toBe('FACE_CHECK_LIMIT');

    const { front } = await submitId(user);

    // Nothing is stored in clear: every verification object is sealed, and the plain uploads
    // are gone.
    const [refRow] = await b.infra.admin`SELECT object_key FROM safety.reference_photos
      WHERE user_id = ${user.id}`;
    const [reviewRow] = await b.infra
      .admin`SELECT id_image_key, id_back_image_key, liveness_frame_key
      FROM safety.verification_reviews WHERE user_id = ${user.id}`;
    const sealedKeys = [
      refRow.object_key,
      reviewRow.id_image_key,
      reviewRow.id_back_image_key,
      reviewRow.liveness_frame_key,
    ];
    for (const key of sealedKeys) {
      expect(key).toMatch(/\.enc$/);
      const stored = await b.storage.read(key, 20_000_000);
      expect(stored.includes(reference.subarray(100, 140))).toBe(false);
      expect(stored.includes(front.subarray(100, 140))).toBe(false);
    }
    for (const key of sealedKeys.slice(0, 3)) {
      expect(await b.storage.head(key.replace(/\.enc$/, ''))).toBeNull();
    }

    const queue = await admin('GET', '/v1/admin/verification-reviews?limit=50');
    const review = queue.body.items.find((/** @type {any} */ r) => r.userId === user.publicId);
    expect(review).toMatchObject({
      path: 'path2',
      phoneVerified: true,
      faceMatch: 99.5,
      livenessConfidence: 99.2,
      idImageUrl: null,
      stated: { collegeName: 'Northfield Institute', gradYear: 2028 },
      possibleDuplicates: [],
    });
    expect(review.images).toEqual(['id_front', 'id_back', 'reference', 'liveness']);

    const image = await admin(
      'GET',
      `/v1/admin/verification-reviews/${review.reviewId}/images/id_front`,
    );
    expect(image.status).toBe(200);
    // Upload fix (ADR 0146): stored as the API's clean copy: JPEG, upright, no metadata (GPS).
    const frontStored = await sharp(Buffer.from(image.body.base64, 'base64')).metadata();
    const frontSent = await sharp(front).metadata();
    expect(frontStored).toMatchObject({
      format: 'jpeg',
      width: frontSent.height,
      height: frontSent.width,
    });
    expect(frontStored.exif).toBeUndefined();
    const ref = await admin(
      'GET',
      `/v1/admin/verification-reviews/${review.reviewId}/images/reference`,
    );
    const refStored = await sharp(Buffer.from(ref.body.base64, 'base64')).metadata();
    expect(refStored.format).toBe('jpeg');
    expect(refStored.exif).toBeUndefined();
    expect(reference.length).toBeGreaterThan(0);
    const logged = await b.infra.admin`SELECT purpose, actor_type FROM platform.pii_access_log
      WHERE subject_id = ${user.id} ORDER BY id`;
    expect(logged.map((r) => r.purpose)).toEqual(
      expect.arrayContaining(['face_match', 'verification_review']),
    );
    expect(logged.filter((r) => r.actor_type === 'staff')).toHaveLength(2);
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT 1 FROM admin.audit_log
        WHERE action = 'verification.image_viewed' AND target_id = ${review.reviewId}`;
      return rows.length === 2 || null;
    }, WAIT_MS);

    // Approval: ID verified, the face joins the collection, the liveness frame goes.
    const approved = await admin(
      'POST',
      `/v1/admin/verification-reviews/${review.reviewId}/decision`,
      {
        decision: 'approve',
      },
    );
    expect(approved.status).toBe(200);
    expect(approved.body.images).not.toContain('liveness');
    await eventually(async () => {
      const [u] = await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`;
      return u?.status === 'active' || null;
    }, WAIT_MS);
    const templates = await b.infra
      .admin`SELECT 1 FROM safety.face_templates WHERE user_id = ${user.id}`;
    expect(templates).toHaveLength(1);
  });

  it('one face, one account: a second account with the same face is flagged for the moderator', async () => {
    const first = await signUp();
    const face = await jpegWithGps({ width: 610, height: 800 });
    await verifyPhone(first, `97${String(Date.now()).slice(-8)}`);
    await referencePhoto(first, face);
    expect((await faceCheck(first, 'pass')).result.status).toBe('passed');
    await submitId(first);
    const queue = await admin('GET', '/v1/admin/verification-reviews?limit=50');
    const r1 = queue.body.items.find((/** @type {any} */ r) => r.userId === first.publicId);
    await admin('POST', `/v1/admin/verification-reviews/${r1.reviewId}/decision`, {
      decision: 'approve',
    });

    const second = await signUp();
    await verifyPhone(second, `96${String(Date.now()).slice(-8)}`);
    await referencePhoto(second, face);
    // Not refused at the check: the moderator decides.
    expect((await faceCheck(second, 'pass')).result.status).toBe('passed');
    await submitId(second);
    const again = await admin('GET', '/v1/admin/verification-reviews?limit=50');
    const r2 = again.body.items.find((/** @type {any} */ r) => r.userId === second.publicId);
    expect(r2.possibleDuplicates).toEqual([
      { userId: first.publicId, similarity: 99.5, banned: false },
    ]);
  });

  it('one account per phone number', async () => {
    const a = await signUp();
    const phone = `95${String(Date.now()).slice(-8)}`;
    await verifyPhone(a, phone);
    const c = await signUp();
    const taken = await b.call('POST', '/v1/auth/phone/otp', { token: c.token, body: { phone } });
    expect(taken.body.error.code).toBe('PHONE_IN_USE');
    const bad = await b.call('POST', '/v1/auth/phone/otp', {
      token: c.token,
      body: { phone: '12345' },
    });
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('the web fallback link starts one attempt, works signed out, and is single-use', async () => {
    const user = await signUp();
    await verifyPhone(user, `94${String(Date.now()).slice(-8)}`);
    await referencePhoto(user, await jpegWithGps({ width: 620, height: 800 }));
    const link = await b.call('POST', '/v1/verification/face-check/web-link', {
      token: user.token,
      body: {},
    });
    expect(link.status).toBe(201);
    expect(link.body.url).toMatch(/\/verify\/face#token=[\w-]{43}$/);
    const token = String(link.body.url.split('token=')[1]);
    const started = await b.call('POST', '/v1/verification/face-check/link/start', {
      body: { token },
    });
    expect(started.status).toBe(201);
    const again = await b.call('POST', '/v1/verification/face-check/link/start', {
      body: { token },
    });
    expect(again.body.error.code).toBe('SECURITY_LINK_INVALID');
    const done = await b.call('POST', '/v1/verification/face-check/link/result', {
      body: { token, faceCheckId: started.body.faceCheckId, simulate: 'pass' },
    });
    expect(done.body.status).toBe('passed');
    const reuse = await b.call('POST', '/v1/verification/face-check/link/result', {
      body: { token, faceCheckId: started.body.faceCheckId },
    });
    expect(reuse.body.error.code).toBe('SECURITY_LINK_INVALID');
    const status = await b.call('GET', '/v1/verification/status', { token: user.token });
    expect(status.body.faceCheck).toBe('passed');
  });

  it('a personal email never creates or signs in to a college-email account', async () => {
    // Without the Path 2 flag a personal address is refused outright.
    const otp = await b.call('POST', '/v1/auth/otp', {
      body: { email: 'someone@personal.example.com', turnstileToken: 'dev' },
    });
    expect(otp.body.error.code).toBe('EMAIL_DOMAIN_NOT_ALLOWED');
    // A Path 2 account signs back in with its personal email.
    const user = await signUp();
    await b.call('POST', '/v1/auth/otp', {
      body: { email: user.email, turnstileToken: 'dev', verification: 'id_card' },
    });
    const code = b.mail.filter((m) => m.to === user.email.toLowerCase()).at(-1)?.code;
    const again = await b.call('POST', '/v1/auth/verify', {
      body: { email: user.email, code, device: { platform: 'web' }, verification: 'id_card' },
    });
    expect(again.status).toBe(200);
    expect(again.body.user).toMatchObject({ userId: user.publicId, newUser: false });
  });

  /** A Path 2 student approved by the moderator, with this face and phone. @param {Buffer} face @param {string} phone */
  async function approvedPathTwo(face, phone) {
    const user = await signUp();
    await verifyPhone(user, phone);
    await referencePhoto(user, face);
    expect((await faceCheck(user, 'pass')).result.status).toBe('passed');
    await submitId(user);
    const queue = await admin('GET', '/v1/admin/verification-reviews?limit=50');
    const review = queue.body.items.find((/** @type {any} */ r) => r.userId === user.publicId);
    const approved = await admin(
      'POST',
      `/v1/admin/verification-reviews/${review.reviewId}/decision`,
      { decision: 'approve' },
    );
    expect(approved.status).toBe(200);
    await eventually(async () => {
      const [u] = await b.infra.admin`SELECT status FROM identity.users WHERE id = ${user.id}`;
      return u?.status === 'active' || null;
    }, WAIT_MS);
    // The app refreshes its tokens after approval: the new token no longer says "pending".
    const refreshed = await b.call('POST', '/v1/auth/refresh', {
      body: { refreshToken: user.refreshToken },
    });
    expect(refreshed.status).toBe(200);
    return {
      ...user,
      token: /** @type {string} */ (
        refreshed.body.accessToken ?? refreshed.body.tokens?.accessToken
      ),
    };
  }

  const phoneNo = (/** @type {string} */ prefix) => `${prefix}${String(Date.now()).slice(-8)}`;

  it('a requested face check on a Path 2 account is matched against the reference photo, never the profile photos', async () => {
    const face = await jpegWithGps({ width: 630, height: 800 });
    const user = await approvedPathTwo(face, phoneNo('93'));
    // Profile photos without a face: they are never compared.
    await b.completeProfile(user);
    const reporter = await b.signUp();
    const filed = await b.call('POST', '/v1/reports', {
      token: reporter.token,
      body: { targetId: user.publicId, context: 'profile', reason: 'fake_profile' },
    });
    const acted = await admin('POST', `/v1/admin/reports/${filed.body.reportId}/actions`, {
      action: 'request_verification',
      note: 'Please confirm it is you.',
    });
    expect(acted.status).toBe(200);
    // The reference photo cannot be swapped to pass the request.
    const swap = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: 1000 } },
    });
    expect(swap.status).toBe(403);

    const before = b.faceCompares.length;
    const wrong = await faceCheck(user, 'other_face');
    expect(wrong.result.status).toBe('failed');
    const right = await faceCheck(user, 'pass');
    expect(right.result.status).toBe('passed');
    // Both checks were compared with the sealed reference photo only.
    const compares = b.faceCompares.slice(before);
    expect(compares).toHaveLength(2);
    // The same stored (clean) copy each time, not anything the client sent later.
    expect(compares[0]?.source.equals(compares[1]?.source)).toBe(true);
    expect((await sharp(compares[0]?.source).metadata()).exif).toBeUndefined();
    expect(face.length).toBeGreaterThan(0);
    const mine = await b.call('GET', '/v1/me/verification-request', { token: user.token });
    expect(mine.body.request.status).toBe('passed');
    const [request] = await b.infra.admin`SELECT match_path FROM safety.verification_requests
      WHERE user_id = ${user.id}`;
    expect(request.match_path).toBe('path2');
    const [profile] = await b.infra
      .admin`SELECT hidden_reasons FROM profiles.profiles WHERE user_id = ${user.id}`;
    expect(profile.hidden_reasons ?? []).not.toContain('verification_request');
  });

  it('a banned face signing up again is flagged; approval needs a written, audited override; the banned phone gets no code', async () => {
    const adminOnly = await (await b.createStaff('admin')).login();
    const face = await jpegWithGps({ width: 640, height: 800 });
    const phone = phoneNo('92');
    const banned = await approvedPathTwo(face, phone);
    const ban = await b.call('POST', '/v1/admin/bans', {
      token: adminOnly,
      body: { userId: banned.publicId, reason: 'Harassment after warnings.' },
    });
    expect(ban.status).toBe(201);

    // The banned phone is refused at the code step (no SMS is sent).
    const third = await signUp();
    await eventually(async () => {
      const res = await b.call('POST', '/v1/auth/phone/otp', {
        token: third.token,
        body: { phone },
      });
      return res.body?.error?.code === 'ACCOUNT_BANNED' || null;
    }, WAIT_MS);
    const sent = b.sms.filter((m) => m.to === `+91${phone}`);
    expect(sent).toHaveLength(1); // only the banned account's own code, before the ban

    // Same face, new email and phone: the check passes (never refused automatically).
    const again = await signUp();
    await verifyPhone(again, phoneNo('91'));
    await referencePhoto(again, face);
    expect((await faceCheck(again, 'pass')).result.status).toBe('passed');
    await submitId(again);
    const queue = await admin('GET', '/v1/admin/verification-reviews?limit=50');
    const review = queue.body.items.find((/** @type {any} */ r) => r.userId === again.publicId);
    expect(review).toMatchObject({
      possibleBanEvasion: true,
      possibleDuplicates: [{ userId: banned.publicId, similarity: 99.5, banned: true }],
      banEvasionOverride: null,
    });
    const decide = (/** @type {Record<string, unknown>} */ body) =>
      admin('POST', `/v1/admin/verification-reviews/${review.reviewId}/decision`, body);
    const plain = await decide({ decision: 'approve' });
    expect(plain.status).toBe(409);
    expect(plain.body.error.code).toBe('BAN_EVASION_OVERRIDE_REQUIRED');
    const noReason = await decide({ decision: 'approve', overrideBanEvasion: true });
    expect(noReason.status).toBe(400);
    const [still] = await b.infra
      .admin`SELECT status FROM safety.verification_reviews WHERE id = ${review.reviewId}`;
    expect(still.status).toBe('pending');
    const reason = 'Twin sibling: different ID number and college year; checked both IDs.';
    const allowed = await decide({ decision: 'approve', overrideBanEvasion: true, reason });
    expect(allowed.status).toBe(200);
    expect(allowed.body).toMatchObject({
      status: 'approved',
      possibleBanEvasion: true,
      banEvasionOverride: { reason },
    });
    const [row] = await b.infra.admin`SELECT ban_evasion_override_reason, ban_evasion_override_by
      FROM safety.verification_reviews WHERE id = ${review.reviewId}`;
    expect(row.ban_evasion_override_reason).toBe(reason);
    expect(row.ban_evasion_override_by).toBeTruthy();
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT details FROM admin.audit_log
        WHERE action = 'verification.approve_ban_evasion_override' AND target_id = ${review.reviewId}`;
      return rows.length === 1 ? rows : null;
    }, WAIT_MS);
  });
});
