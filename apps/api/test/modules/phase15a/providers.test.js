// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { createMsg91Sms } from '../../../src/modules/identity/adapters/sms/msg91.js';
import {
  createDevFaceVerification,
  DEV_OTHER_FACE,
} from '../../../src/modules/safety/adapters/face/dev.js';
import { createRekognitionFaceVerification } from '../../../src/modules/safety/adapters/face/rekognition.js';

describe('MSG91 SMS adapter (ADR 0039)', () => {
  it('sends the DLT ids and the code to the Flow API, with the key only in a header', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ type: 'success' }), { status: 200 }),
    );
    const sms = createMsg91Sms({
      authKey: 'k-placeholder',
      templateId: 't1',
      entityId: 'pe1',
      senderId: 'VOUCHA',
      fetchImpl: /** @type {any} */ (fetchImpl),
    });
    await sms.sendOtp({ to: '+919876543210', code: '123456' });
    const [url, init] = /** @type {any} */ (fetchImpl.mock.calls[0]);
    expect(url).toBe('https://control.msg91.com/api/v5/flow');
    expect(init.headers.authkey).toBe('k-placeholder');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      template_id: 't1',
      PE_ID: 'pe1',
      sender: 'VOUCHA',
      recipients: [{ mobiles: '919876543210', otp: '123456' }],
    });
    expect(init.body).not.toContain('k-placeholder');
  });

  it('a refusal or an HTTP error throws (the code is then not reported as sent)', async () => {
    const refused = createMsg91Sms({
      authKey: 'k',
      templateId: 't',
      entityId: 'p',
      fetchImpl: /** @type {any} */ (async () => new Response('{"type":"error"}', { status: 200 })),
    });
    await expect(refused.sendOtp({ to: '+919876543210', code: '1' })).rejects.toThrow();
    const down = createMsg91Sms({
      authKey: 'k',
      templateId: 't',
      entityId: 'p',
      fetchImpl: /** @type {any} */ (async () => new Response('', { status: 503 })),
    });
    await expect(down.sendOtp({ to: '+919876543210', code: '1' })).rejects.toThrow(/503/);
  });
});

describe('dev face verification (ADR 0032)', () => {
  it('is deterministic: liveness passes unless spoofed; same bytes = same face', async () => {
    const face = createDevFaceVerification();
    const me = Buffer.from('my face');
    const { sessionId } = await face.createLivenessSession();
    face.simulate(sessionId, { image: me });
    const live = await face.getLivenessResult(sessionId);
    expect(live).toMatchObject({ status: 'SUCCEEDED', confidence: 99.2 });
    expect(await face.getLivenessResult(sessionId)).toMatchObject({ status: 'EXPIRED' });
    const spoofed = await face.createLivenessSession();
    face.simulate(spoofed.sessionId, { spoof: true, image: me });
    expect((await face.getLivenessResult(spoofed.sessionId)).confidence).toBeLessThan(50);
    expect((await face.compareFaces(me, me)).similarity).toBeGreaterThan(95);
    expect((await face.compareFaces(me, DEV_OTHER_FACE)).similarity).toBeLessThan(50);
    const { faceId } = await face.indexFace(me, 'u1');
    expect(await face.searchFace(me, 90)).toEqual([{ faceId, externalId: 'u1', similarity: 99.5 }]);
    await face.deleteFace(faceId);
    expect(await face.searchFace(me, 90)).toEqual([]);
  });
});

/**
 * Real-provider tests (owner run rule): they run only when the owner's `vouch-face` key is in
 * the environment, and are skipped otherwise. Nothing here is mocked.
 */
const hasFaceKeys = Boolean(
  process.env.FACE_AWS_ACCESS_KEY_ID &&
  process.env.FACE_AWS_SECRET_ACCESS_KEY &&
  process.env.FACE_LIVENESS_CLIENT_ROLE_ARN,
);
describe.skipIf(!hasFaceKeys)(
  'Rekognition face verification, real AWS (needs FACE_AWS_* keys)',
  () => {
    const face = () =>
      createRekognitionFaceVerification({
        region: process.env.FACE_AWS_REGION ?? 'ap-south-1',
        accessKeyId: String(process.env.FACE_AWS_ACCESS_KEY_ID),
        secretAccessKey: String(process.env.FACE_AWS_SECRET_ACCESS_KEY),
        collectionId: `${process.env.FACE_COLLECTION_ID ?? 'vouch-faces'}-test`,
        clientRoleArn: String(process.env.FACE_LIVENESS_CLIENT_ROLE_ARN),
      });

    it('creates a liveness session in Mumbai and hands out stream-only credentials', async () => {
      const provider = face();
      const { sessionId } = await provider.createLivenessSession();
      expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);
      const creds = await provider.clientCredentials();
      expect(creds.region).toBe(process.env.FACE_AWS_REGION ?? 'ap-south-1');
      expect(creds.sessionToken.length).toBeGreaterThan(20);
      const result = await provider.getLivenessResult(sessionId);
      expect(['CREATED', 'IN_PROGRESS', 'EXPIRED', 'FAILED']).toContain(result.status);
    }, 30_000);
  },
);

const hasSmsKeys = Boolean(process.env.MSG91_AUTH_KEY && process.env.SMS_TEST_TO);
describe.skipIf(!hasSmsKeys)('MSG91, real SMS (needs MSG91_* keys and SMS_TEST_TO)', () => {
  it('sends one code to the owner’s test number', async () => {
    const sms = createMsg91Sms({
      authKey: String(process.env.MSG91_AUTH_KEY),
      templateId: String(process.env.MSG91_TEMPLATE_ID),
      entityId: String(process.env.DLT_ENTITY_ID),
      ...(process.env.SMS_SENDER_ID ? { senderId: process.env.SMS_SENDER_ID } : {}),
    });
    await sms.sendOtp({ to: String(process.env.SMS_TEST_TO), code: '424242' });
  }, 30_000);
});
