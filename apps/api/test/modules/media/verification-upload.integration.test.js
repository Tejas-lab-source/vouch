// @ts-check
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { FACE_NOTICE, startBackend } from '../phase10/harness.js';
import { jpegWithGps } from './images.js';

const NO_PHONE = {
  ...FACE_NOTICE,
  APP_MIN_SUPPORTED_VERSION: '1.1.0',
  SMS_PROVIDER: 'off',
  FACE_SIGNUP_PHONE_REQUIRED: 'false',
  RATE_LIMIT_OTP_IP_HOUR: '1000',
  RATE_LIMIT_VERIFY_IP_15M: '1000',
  RATE_LIMIT_FACE_SIGNUP_IP_DAY: '1000',
};
const PRIVATE = 'vouch-private';

/**
 * Upload fix (ADR 0146): the face sign-up photo step end to end against a real S3 server
 * (SeaweedFS), with the public bucket and a private one (`R2_PRIVATE_BUCKET`). The image goes
 * to the API over the signed-in session; only an encrypted copy is stored, in the private
 * bucket; every failure has its own code.
 */
describe('verification images through the API, into the private bucket', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let width = 3000;

  beforeAll(async () => {
    b = await startBackend({ ...NO_PHONE, R2_PRIVATE_BUCKET: PRIVATE });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {number} sizeBytes */
  const createReference = (user, sizeBytes) =>
    b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes } },
    });

  it('a large camera photo: sent to the API, encrypted, stored only in the private bucket', async () => {
    const user = await b.signUpFaceNoPhone();
    const photo = await jpegWithGps({ width: ++width, height: 4000 }); // GPS + orientation 6
    const created = await createReference(user, photo.length);
    expect(created.status).toBe(201);
    // The target is our API, never a storage host.
    expect(created.body.photo.method).toBe('PUT');
    expect(created.body.photo.uploadId).toBeTruthy();
    expect(new URL(created.body.photo.url).pathname).toBe(
      `/v1/verification/uploads/${created.body.photo.uploadId}`,
    );
    expect(created.body.photo.url).not.toContain(b.s3.endpoint);

    // Not sent yet: the submit says which step is missing.
    const early = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(early.body.error.code).toBe('UPLOAD_NOT_UPLOADED');

    const sent = await b.sendImage(user.token, created.body.photo, photo);
    expect(sent).toEqual({ status: 200, body: { stored: true } });
    const stored = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);

    const [row] = await b.infra.admin`SELECT object_key, content_type FROM safety.reference_photos
      WHERE user_id = ${user.id}`;
    expect(row.object_key).toMatch(/^verification\/ref\/.+\.jpg\.enc$/);
    expect(row.content_type).toBe('image/jpeg');
    // Only the encrypted copy exists, and only in the private bucket.
    expect(await b.privateStorage?.head(row.object_key)).not.toBeNull();
    expect(await b.storage.head(row.object_key)).toBeNull();
    const plainKey = row.object_key.replace(/\.jpg\.enc$/, '');
    for (const key of [plainKey, `${plainKey}.jpg`]) {
      expect(await b.storage.head(key)).toBeNull();
      expect(await b.privateStorage?.head(key)).toBeNull();
    }
    const sealed = await /** @type {any} */ (b.privateStorage).read(row.object_key, 20_000_000);
    expect(sealed.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false);
    expect(sealed.includes(Buffer.from('VouchTestCam'))).toBe(false);
    // Neither bucket serves it to the public.
    for (const base of [b.s3.publicBaseUrl, `${b.s3.endpoint}/${PRIVATE}`]) {
      expect((await fetch(`${base}/${row.object_key}`)).status).toBeGreaterThanOrEqual(400);
    }

    // The live check reads it back (decrypted in memory): the face check passes, and its
    // frame is written to the private bucket too.
    const started = await b.call('POST', '/v1/verification/face-check', {
      token: user.token,
      body: {},
    });
    expect(started.status).toBe(201);
    const result = await b.call(
      'POST',
      `/v1/verification/face-check/${started.body.faceCheckId}/result`,
      { token: user.token, body: { simulate: 'pass' } },
    );
    expect(result.body.status).toBe('passed');
    const [check] = await b.infra.admin`SELECT frame_key FROM safety.face_checks
      WHERE id = ${started.body.faceCheckId}`;
    if (check?.frame_key) {
      expect(await b.privateStorage?.head(check.frame_key)).not.toBeNull();
      expect(await b.storage.head(check.frame_key)).toBeNull();
    }
    // The stored copy the provider compared is a clean JPEG: upright, at most 2048 px, no EXIF.
    const compared = b.faceCompares.at(-1)?.source;
    const meta = await sharp(compared).metadata();
    // Sent 3001 × 4000 with EXIF orientation 6 (rotate 90°): stored upright as 2048 × 1537.
    expect(meta).toMatchObject({ format: 'jpeg', width: 2048, height: 1537 });
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
  });

  it('each failure has its own code', async () => {
    const user = await b.signUpFaceNoPhone();
    const photo = await jpegWithGps({ width: ++width, height: 900 });
    const created = await createReference(user, photo.length);
    const target = created.body.photo;

    // An iPhone HEIC photo.
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from('ftypheic'),
      Buffer.alloc(200),
    ]);
    const asHeic = await b.sendImage(user.token, target, heic, 'image/heic');
    expect(asHeic.status).toBe(415);
    expect(asHeic.body.error).toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
      details: { format: 'heic' },
    });
    // Not an image at all, whatever the header says.
    const notImage = await b.sendImage(user.token, target, Buffer.from('<svg></svg>'));
    expect(notImage.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    // More than 10 MB: refused before it is read into memory past the limit.
    const huge = Buffer.concat([photo, Buffer.alloc(10 * 1024 * 1024)]);
    const tooBig = await b.sendImage(user.token, target, huge);
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error.code).toBe('FILE_TOO_LARGE');
    // Someone else's upload, or no session.
    const other = await b.signUpFaceNoPhone();
    expect((await b.sendImage(other.token, target, photo)).body.error.code).toBe('NOT_FOUND');
    const anonymous = await b.app.http.inject({
      method: 'PUT',
      url: new URL(target.url).pathname,
      headers: { 'content-type': 'image/jpeg', 'x-app-version': '1.1.0' },
      payload: photo,
    });
    expect(anonymous.statusCode).toBe(401);
    // Without a session even an oversized body is refused as 401, not 413: the session is
    // checked before the body is read, so nobody can make the server buffer it anonymously.
    for (const path of [
      new URL(target.url).pathname,
      '/v1/media/uploads/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b/content',
    ]) {
      const anonymousHuge = await b.app.http.inject({
        method: 'PUT',
        url: path,
        headers: { 'content-type': 'image/jpeg', 'x-app-version': '1.1.0' },
        payload: huge,
      });
      expect(anonymousHuge.statusCode).toBe(401);
    }
    // A failed attempt stored nothing; a good one still works.
    expect((await b.sendImage(user.token, target, photo)).status).toBe(200);
  });

  it('a profile photo goes through the API too, then is processed as before', async () => {
    const user = await b.signUp();
    const photo = await jpegWithGps({ width: 900, height: 1200 });
    const created = await b.call('POST', '/v1/media/uploads', {
      token: user.token,
      body: { contentType: 'image/jpeg', sizeBytes: photo.length },
    });
    expect(created.status).toBe(201);
    const path = `/v1/media/uploads/${created.body.uploadId}/content`;
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const wrongType = await b.sendImage(user.token, path, png, 'image/png');
    expect(wrongType.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const sent = await b.sendImage(user.token, path, photo);
    expect(sent).toEqual({
      status: 200,
      body: { uploadId: created.body.uploadId, stored: true },
    });
    const confirmed = await b.call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, {
      token: user.token,
      body: {},
    });
    expect(confirmed.status).toBe(202);
    const again = await b.sendImage(user.token, path, photo);
    expect(again.body.error.code).toBe('CONFLICT');
  });
});

describe('verification images when the private bucket is unreachable', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend(
      // An S3 server refuses a bucket name like this one, so every write fails, as when the
      // storage is down. (SeaweedFS would create a merely missing bucket on the first write.)
      { ...NO_PHONE, R2_PRIVATE_BUCKET: 'Not..A_Bucket' },
      { createPrivateBucket: false },
    );
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('says storage is unavailable (503), and nothing lands in the public bucket', async () => {
    const user = await b.signUpFaceNoPhone();
    const photo = await jpegWithGps({ width: 700, height: 900 });
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: photo.length } },
    });
    const sent = await b.sendImage(user.token, created.body.photo, photo);
    expect(sent.status).toBe(503);
    expect(sent.body.error.code).toBe('STORAGE_UNAVAILABLE');
    const key = `verification/ref/${created.body.uploadId}`;
    for (const k of [key, `${key}.jpg`, `${key}.jpg.enc`]) {
      expect(await b.storage.head(k)).toBeNull();
    }
  });
});
