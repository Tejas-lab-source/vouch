// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { FACE_NOTICE, startBackend } from '../phase10/harness.js';

/**
 * Phase 32 (ADR 0145): the free Render server can sleep or restart in the middle of a live face
 * check. Nobody is wrongly activated (only a read result activates), nobody is stuck (the open
 * check is closed as `abandoned` and is not a used attempt), and a frame written just before a
 * crash is tracked and deleted (its key is reserved on the check before the write).
 */
describe('face checks across a server sleep or restart (Phase 32)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  let width = 1100;

  beforeAll(async () => {
    b = await startBackend({
      ...FACE_NOTICE,
      APP_MIN_SUPPORTED_VERSION: '1.1.0',
      SMS_PROVIDER: 'off',
      FACE_SIGNUP_PHONE_REQUIRED: 'false',
      RATE_LIMIT_OTP_IP_HOUR: '1000',
      RATE_LIMIT_VERIFY_IP_15M: '1000',
      RATE_LIMIT_FACE_SIGNUP_IP_DAY: '1000',
    });
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  async function ready() {
    const user = await b.signUpFaceNoPhone();
    const bytes = await jpegWithGps({ width: ++width, height: 800 });
    const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
      token: user.token,
      body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
    });
    await fetch(created.body.photo.url, {
      method: 'PUT',
      headers: created.body.photo.headers,
      body: bytes,
    });
    const stored = await b.call('POST', '/v1/verification/reference-photo', {
      token: user.token,
      body: { uploadId: created.body.uploadId },
    });
    expect(stored.status).toBe(201);
    return user;
  }
  const status = async (/** @type {any} */ user) =>
    (await b.call('GET', '/v1/verification/status', { token: user.token })).body;
  const start = (/** @type {any} */ user) =>
    b.call('POST', '/v1/verification/face-check', { token: user.token, body: {} });
  const tick = () =>
    b.app.boot.jobs
      .find((/** @type {any} */ j) => j.name === 'safety.faceTemplateTick')
      .handler({ data: {} });
  const accountStatus = async (/** @type {string} */ id) =>
    (await b.infra.admin`SELECT status FROM identity.users WHERE id = ${id}`)[0]?.status;

  it('closes a check whose result was never read: no attempt used, the frame deleted, nobody activated', async () => {
    const user = await ready();
    const before = (await status(user)).faceChecksLeftToday;
    const started = await start(user);
    expect(started.status).toBe(201);
    const id = started.body.faceCheckId;
    expect((await status(user)).faceChecksLeftToday).toBe(before - 1);

    // A crash just after the frame was written: the key was reserved on the check first.
    const key = `verification/frames/${id}/crashed.enc`;
    await b.storage.write(key, Buffer.from('sealed'), { contentType: 'application/octet-stream' });
    await b.infra.admin`UPDATE safety.face_checks SET frame_key = ${key},
        created_at = now() - interval '31 minutes' WHERE id = ${id}`;
    expect(await b.storage.head(key)).not.toBeNull();

    await tick();
    const [row] = await b.infra.admin`SELECT status, failure, frame_key FROM safety.face_checks
      WHERE id = ${id}`;
    expect(row).toMatchObject({ status: 'failed', failure: 'abandoned', frame_key: null });
    expect(await b.storage.head(key)).toBeNull();
    // Not a used attempt, and the account is still waiting, never activated.
    expect((await status(user)).faceChecksLeftToday).toBe(before);
    expect(await accountStatus(user.id)).not.toBe('active');

    // Reading the old result later changes nothing; a new check starts normally.
    const late = await b.call('POST', `/v1/verification/face-check/${id}/result`, {
      token: user.token,
      body: { simulate: 'pass' },
    });
    expect(late.body.status).toBe('failed');
    expect(await accountStatus(user.id)).not.toBe('active');
    const again = await start(user);
    expect(again.status).toBe(201);
    const done = await b.call(
      'POST',
      `/v1/verification/face-check/${again.body.faceCheckId}/result`,
      {
        token: user.token,
        body: { simulate: 'pass' },
      },
    );
    expect(done.body.status).toBe('passed');
  });

  it('leaves a recent open check alone (the person may still be on the camera)', async () => {
    const user = await ready();
    const started = await start(user);
    await tick();
    const [row] = await b.infra.admin`SELECT status FROM safety.face_checks
      WHERE id = ${started.body.faceCheckId}`;
    expect(row.status).toBe('started');
  });

  it('a retried result after a crash reuses the reserved frame key (no second frame)', async () => {
    const user = await ready();
    const started = await start(user);
    const id = started.body.faceCheckId;
    const key = `verification/frames/${id}/reserved.enc`;
    await b.infra.admin`UPDATE safety.face_checks SET frame_key = ${key} WHERE id = ${id}`;
    const done = await b.call('POST', `/v1/verification/face-check/${id}/result`, {
      token: user.token,
      body: { simulate: 'pass' },
    });
    expect(done.body.status).toBe('passed');
    const [row] = await b.infra.admin`SELECT frame_key, template_status FROM safety.face_checks
      WHERE id = ${id}`;
    // The frame written is the reserved one (kept until the template is saved, then deleted).
    expect([key, null]).toContain(row.frame_key);
  });
});
