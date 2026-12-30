// @ts-check
import { EVENTS } from '@vouch/contracts';
import { createSharpProcessor } from '../../../src/modules/media/adapters/image/sharp.js';
import { VERIFICATION_MAX_EDGE } from '../../../src/modules/media/application/direct.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createConsumer } from '../../../src/platform/events/consume.js';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';
import { startBackend, WAIT_MS, FACE_NOTICE } from '../phase10/harness.js';

/** The API's image processor, to know the bytes it stores for a reference photo. */
const stored = createSharpProcessor({ maxPixels: 40_000_000, quality: 82 });

/**
 * Phase 30, owner fixes 1 and 3 (ADR 0140).
 * Fix 1: an automatically approved face sign-up is activated only once its face template is
 * saved. Saving is durable (state on the face check row, retried by the minute tick) and
 * idempotent (one template per account, a face indexed before a crash is adopted); after the
 * last retry staff are alerted and can retry; the sealed frame is kept until the template is
 * saved; two accounts with the same face finishing at the same moment never both activate.
 * Fix 3: a face sign-up whose estimated age range starts under FACE_SIGNUP_MIN_AGE_LOW goes to
 * a person (never refused automatically, the estimate never shown).
 */
// Each test waits for the outbox (activation) and may wait for the template lock held by the live
// minute schedule (up to 5 s by design), so the 10 s default is too tight under a full-suite load.
describe(
  'Face sign-up: durable face template and the age rule (Phase 30 fixes)',
  { timeout: 60_000 },
  () => {
    /** @type {Awaited<ReturnType<typeof startBackend>>} */
    let b;
    /** @type {string} */
    let moderator;
    let width = 900;
    /** The dev provider's own methods, restored after each test. */
    /** @type {any} */
    let original;

    beforeAll(async () => {
      b = await startBackend({
        ...FACE_NOTICE,
        APP_MIN_SUPPORTED_VERSION: '1.1.0',
        RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: '1000',
        RATE_LIMIT_OTP_IP_HOUR: '1000',
        RATE_LIMIT_VERIFY_IP_15M: '1000',
      });
      moderator = await (await b.createStaff('moderator')).login();
      original = { indexFace: b.face.indexFace, detectAge: b.face.detectAge };
    }, HOOK_TIMEOUT_MS);
    afterEach(() => {
      Object.assign(b.face, original);
    });
    afterAll(async () => {
      await b?.stop();
    }, HOOK_TIMEOUT_MS);

    const newFace = () => jpegWithGps({ width: ++width, height: 820 });

    /** @param {any} user @param {Buffer} bytes */
    async function referencePhoto(user, bytes) {
      const created = await b.call('POST', '/v1/verification/reference-photo/uploads', {
        token: user.token,
        body: { photo: { contentType: 'image/jpeg', sizeBytes: bytes.length } },
      });
      expect(created.status).toBe(201);
      const res = await b.sendImage(user.token, created.body.photo, bytes);
      expect(res.status).toBe(200);
      const stored = await b.call('POST', '/v1/verification/reference-photo', {
        token: user.token,
        body: { uploadId: created.body.uploadId },
      });
      expect(stored.status).toBe(201);
    }

    /** A face sign-up with its reference photo, ready for the live check. @param {Buffer} [face] */
    async function ready(face) {
      const user = await b.signUpFace();
      const bytes = face ?? (await newFace());
      await referencePhoto(user, bytes);
      // Upload fix (ADR 0146): the API stores (and the face provider sees) its clean copy.
      return {
        ...user,
        face: (
          await /** @type {NonNullable<typeof stored.normalize>} */ (stored.normalize)(bytes, {
            maxEdge: VERIFICATION_MAX_EDGE,
          })
        ).data,
      };
    }

    /** @param {any} user */
    async function startCheck(user) {
      const started = await b.call('POST', '/v1/verification/face-check', {
        token: user.token,
        body: {},
      });
      expect(started.status).toBe(201);
      return /** @type {string} */ (started.body.faceCheckId);
    }

    /** @param {any} user @param {string} id */
    async function finishCheck(user, id) {
      const result = await b.call('POST', `/v1/verification/face-check/${id}/result`, {
        token: user.token,
        body: { simulate: 'pass' },
      });
      expect(result.status).toBe(200);
      return result.body;
    }

    /** @param {any} user */
    const passCheck = async (user) => {
      const id = await startCheck(user);
      return { id, result: await finishCheck(user, id) };
    };

    /** @param {string} id */
    const accountOf = async (id) =>
      /** @type {any} */ (
        (
          await b.infra
            .admin`SELECT status, verification_method FROM identity.users WHERE id = ${id}`
        )[0]
      );
    /** @param {string} id */
    const checkRow = async (id) =>
      /** @type {any} */ (
        (
          await b.infra.admin`SELECT decision, review_reason, frame_key, template_status,
          template_attempts, template_error FROM safety.face_checks WHERE id = ${id}`
        )[0]
      );
    /** @param {string} userId */
    const templates = (userId) =>
      b.infra.admin`SELECT face_id FROM safety.face_templates WHERE user_id = ${userId}`;
    /** @param {string} userId */
    const facePassedEvents = (userId) =>
      b.infra.admin`SELECT id, payload, created_at FROM platform.outbox
      WHERE name = 'verification.face_passed.v1' AND payload->>'userId' = ${userId}`;
    /** @param {any} user */
    const status = async (user) =>
      (await b.call('GET', '/v1/verification/status', { token: user.token })).body;
    /** The faces the provider's collection holds for an account. @param {any} user */
    const collectionFaces = async (user) =>
      (await b.face.searchFace(user.face, 0)).filter(
        (/** @type {any} */ h) => h.externalId === user.id,
      );
    /** @param {string} id */
    const activated = (id) =>
      eventually(async () => ((await accountOf(id)).status === 'active' ? true : null), WAIT_MS);

    /** Runs the minute tick now, as if the backoff had passed. */
    async function tickNow() {
      await b.infra.admin`UPDATE safety.face_checks SET template_next_at = now()
      WHERE template_status = 'pending'`;
      const tick = b.app.boot.jobs.find(
        (/** @type {any} */ j) => j.name === 'safety.faceTemplateTick',
      );
      return tick.handler({ data: {} });
    }
    /**
     * Runs the tick until the check's template is saved (the live minute schedule may hold the
     * lock or get there first; either way it is saved once), then checks the activation event
     * was written with it, then waits for the account. Each step fails on its own, so a slow
     * step is named. @param {string} faceCheckId @param {string} userId
     */
    async function savedThenActivated(faceCheckId, userId) {
      await eventually(async () => {
        await tickNow();
        return (await checkRow(faceCheckId)).template_status === 'saved' ? true : null;
      }, WAIT_MS);
      expect(await facePassedEvents(userId)).toHaveLength(1);
      await activated(userId);
    }
    /** @param {string} name */
    const gauge = async (name) => {
      const metric = b.app.platform.metrics.registry.getSingleMetric(name);
      return metric ? (await metric.get()).values.at(0)?.value : undefined;
    };

    /** @param {string} publicId */
    async function reviewOf(publicId) {
      const queue = await b.call('GET', '/v1/admin/verification-reviews?limit=50', {
        token: moderator,
      });
      return queue.body.items.find((/** @type {any} */ r) => r.userId === publicId) ?? null;
    }

    // --- Fix 1: the face template ----------------------------------------------------------

    it('indexFace fails once then succeeds: "checking" meanwhile, frame kept, then saved and activated once', async () => {
      const user = await ready();
      let calls = 0;
      b.face.indexFace = async (/** @type {Buffer} */ image, /** @type {string} */ externalId) => {
        calls += 1;
        if (calls === 1)
          throw Object.assign(new Error('throttled'), { name: 'ThrottlingException' });
        return original.indexFace(image, externalId);
      };
      const pass = await passCheck(user);
      expect(pass.result).toMatchObject({ status: 'passed' });

      // Not active, no template, no activation event; the user sees the neutral "checking".
      const waiting = await checkRow(pass.id);
      expect(waiting).toMatchObject({
        decision: 'auto_approved',
        template_status: 'pending',
        template_attempts: 1,
        template_error: 'ThrottlingException',
      });
      expect(waiting.frame_key).toBeTruthy();
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });
      expect(await templates(user.id)).toHaveLength(0);
      expect(await facePassedEvents(user.id)).toHaveLength(0);
      expect((await status(user)).accountCheck).toBe('checking');
      // The sealed frame is still stored.
      expect((await b.storage.read(waiting.frame_key, 10 * 1024 * 1024)).length).toBeGreaterThan(0);

      // The tick tries again: saved, then activated (identity) through the outbox, once.
      // (The minute schedule may get there first; either way it is saved once.)
      await savedThenActivated(pass.id, user.id);
      expect(await templates(user.id)).toHaveLength(1);
      expect(await collectionFaces(user)).toHaveLength(1);
      // The activation event (identity activates; profiles re-checks the main photo) is written
      // in the transaction that saves the template, never before it (none while pending, above).
      expect(await facePassedEvents(user.id)).toHaveLength(1);
      await eventually(async () => ((await checkRow(pass.id)).frame_key === null ? true : null));
      expect(await checkRow(pass.id)).toMatchObject({ template_status: 'saved' });
      expect(calls).toBe(2);
    });

    it('indexFace keeps failing: staff are alerted, the frame is kept, and a staff retry saves it once', async () => {
      const user = await ready();
      b.face.indexFace = async () => {
        throw Object.assign(new Error('down'), { name: 'ServiceUnavailableException' });
      };
      const pass = await passCheck(user);
      expect(pass.result).toMatchObject({ status: 'passed' });
      // The first try ran with the check; the tick runs the rest until the last one fails.
      await eventually(async () => {
        await tickNow();
        return (await checkRow(pass.id)).template_status === 'failed' ? true : null;
      }, WAIT_MS);
      const failed = await checkRow(pass.id);
      expect(failed.template_attempts).toBe(6);
      expect(failed.frame_key).toBeTruthy();
      expect((await b.storage.read(failed.frame_key, 10 * 1024 * 1024)).length).toBeGreaterThan(0);
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });
      expect((await status(user)).accountCheck).toBe('checking');
      // A failed template is not retried by the tick (it waits for staff), and is alerted.
      await tickNow();
      expect((await checkRow(pass.id)).template_attempts).toBe(6);
      expect(await gauge('vouch_face_templates_failed')).toBeGreaterThanOrEqual(1);

      // Staff see it (no images, no personal data) and retry once the provider is back.
      const list = await b.call('GET', '/v1/admin/face-templates/failed', { token: moderator });
      expect(list.status).toBe(200);
      const row = list.body.items.find((/** @type {any} */ r) => r.faceCheckId === pass.id);
      expect(row).toMatchObject({ userPublicId: user.publicId, attempts: 6 });
      expect(row.error).toBe('ServiceUnavailableException');
      b.face.indexFace = original.indexFace;
      const retried = await b.call('POST', `/v1/admin/face-templates/${pass.id}/retry`, {
        token: moderator,
      });
      expect(retried.status).toBe(200);
      expect(retried.body).toEqual({ status: 'saved' });
      await activated(user.id);
      // Retrying again is safe: nothing changes, still one template.
      const again = await b.call('POST', `/v1/admin/face-templates/${pass.id}/retry`, {
        token: moderator,
      });
      expect(again.body).toEqual({ status: 'saved' });
      expect(await templates(user.id)).toHaveLength(1);
      expect(await collectionFaces(user)).toHaveLength(1);
      expect(await facePassedEvents(user.id)).toHaveLength(1);
      const audit = await b.infra.admin`SELECT 1 FROM admin.audit_log
      WHERE action = 'verification.face_template_retried' AND target_id = ${pass.id}`;
      expect(audit).toHaveLength(1);
      await tickNow();
      expect(await gauge('vouch_face_templates_failed')).toBe(0);
    });

    it('the process stops between indexing and saving: the indexed face is adopted, never indexed twice', async () => {
      const user = await ready();
      let indexed = 0;
      // The provider indexes the face, then the process dies before the row is written.
      b.face.indexFace = async (/** @type {Buffer} */ image, /** @type {string} */ externalId) => {
        indexed += 1;
        await original.indexFace(image, externalId);
        throw new Error('process stopped');
      };
      const pass = await passCheck(user);
      expect(pass.result).toMatchObject({ status: 'passed' });
      expect(await checkRow(pass.id)).toMatchObject({ template_status: 'pending' });
      expect(await templates(user.id)).toHaveLength(0);
      expect(await collectionFaces(user)).toHaveLength(1);
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });

      // After the restart the tick finds the face already in the collection under this account.
      b.face.indexFace = original.indexFace;
      // (The minute schedule may get there first; either way it is saved once.)
      await savedThenActivated(pass.id, user.id);
      const faces = await collectionFaces(user);
      expect(faces).toHaveLength(1);
      expect((await templates(user.id)).map((/** @type {any} */ t) => t.face_id)).toEqual([
        faces[0].faceId,
      ]);
      expect(indexed).toBe(1);
    });

    it('a replayed activation event, or the tick running again, changes nothing', async () => {
      const user = await ready();
      const pass = await passCheck(user);
      expect(pass.result).toMatchObject({ status: 'passed' });
      await activated(user.id);
      const [event] = await facePassedEvents(user.id);
      const consumer = b.app.boot.consumers.find(
        (/** @type {any} */ c) =>
          c.module === 'identity' && c.event === 'verification.face_passed.v1',
      );
      const deliver = createConsumer({
        db: b.app.platform.db,
        consumer: 'identity',
        event: EVENTS['verification.face_passed.v1'],
        handler: consumer.handler,
      });
      const envelope = (/** @type {number} */ id) => ({
        data: {
          id,
          name: 'verification.face_passed.v1',
          version: 1,
          occurredAt: event.created_at.toISOString(),
          traceId: null,
          payload: event.payload,
        },
      });
      await eventually(
        async () =>
          (
            await b.infra.admin`SELECT 1 FROM platform.inbox
            WHERE consumer = 'identity' AND event_id = ${event.id}`
          ).length === 1,
        WAIT_MS,
      );
      expect(await deliver(envelope(Number(event.id)))).toBe('duplicate');
      expect(await deliver(envelope(Number(event.id) + 1_000_000))).toBe('processed');
      expect(await accountOf(user.id)).toEqual({ status: 'active', verification_method: 'face' });
      // The saver itself: nothing is due, and the saved check is skipped.
      await tickNow();
      expect(await checkRow(pass.id)).toMatchObject({ template_status: 'saved' });
      expect(await templates(user.id)).toHaveLength(1);
      expect(await collectionFaces(user)).toHaveLength(1);
      expect(await facePassedEvents(user.id)).toHaveLength(1);
    });

    it('two accounts with the same face finishing at the same moment: one activates, the other goes to a person', async () => {
      const face = await newFace();
      const first = await ready(face);
      const second = await ready(face);
      const [a, c] = [await startCheck(first), await startCheck(second)];
      // Both searches run before either face is indexed (the race the lock closes).
      const [ra, rc] = await Promise.all([finishCheck(first, a), finishCheck(second, c)]);
      expect([ra.status, rc.status]).toEqual(['passed', 'passed']);
      await tickNow();
      const accounts = await eventually(async () => {
        const both = [await accountOf(first.id), await accountOf(second.id)];
        const reviewed = await Promise.all([reviewOf(first.publicId), reviewOf(second.publicId)]);
        const active = both.filter((x) => x.status === 'active').length;
        const held = reviewed.filter(Boolean).length;
        return active === 1 && held === 1 ? { both, reviewed } : null;
      }, WAIT_MS);
      const winner = accounts.both[0].status === 'active' ? first : second;
      const loser = winner === first ? second : first;
      expect(await accountOf(loser.id)).toMatchObject({ status: 'pending_review' });
      const review = await reviewOf(loser.publicId);
      expect(review).toMatchObject({ path: 'face', status: 'pending' });
      expect((await status(loser)).accountCheck).toBe('checking');
      // One template, for the winner only.
      expect(await templates(winner.id)).toHaveLength(1);
      expect(await templates(loser.id)).toHaveLength(0);
      expect(await facePassedEvents(loser.id)).toHaveLength(0);
    });

    // --- Fix 3: the age rule for automatic activation --------------------------------------

    /** @param {{ ageLow: number, ageHigh: number } | null} estimate */
    async function withEstimate(estimate) {
      b.face.detectAge = async () => estimate;
      const user = await ready();
      const pass = await passCheck(user);
      return { user, pass };
    }

    it.each([
      [{ ageLow: 14, ageHigh: 17 }],
      [{ ageLow: 14, ageHigh: 20 }],
      [{ ageLow: 17, ageHigh: 25 }],
    ])('an estimate of %o goes to a person (never refused, never shown)', async (estimate) => {
      const { user, pass } = await withEstimate(estimate);
      // Passed for the user (no refusal), held for a person as "checking".
      expect(pass.result).toMatchObject({ status: 'passed' });
      expect(await checkRow(pass.id)).toMatchObject({
        decision: 'manual_review',
        review_reason: 'under_age',
        template_status: null,
      });
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });
      const seen = await status(user);
      expect(seen.accountCheck).toBe('checking');
      expect(JSON.stringify(seen)).not.toMatch(/age|under/i);
      const review = await reviewOf(user.publicId);
      expect(review).toMatchObject({ path: 'face', status: 'pending' });
      expect(await templates(user.id)).toHaveLength(0);
    });

    it('an estimate of 18–26 activates automatically', async () => {
      const { user, pass } = await withEstimate({ ageLow: 18, ageHigh: 26 });
      expect(pass.result).toMatchObject({ status: 'passed' });
      await activated(user.id);
      expect(await checkRow(pass.id)).toMatchObject({
        decision: 'auto_approved',
        review_reason: null,
        template_status: 'saved',
      });
    });

    it('no estimate: a provider error first (try again), then a person', async () => {
      b.face.detectAge = async () => null;
      const user = await ready();
      const first = await passCheck(user);
      expect(first.result).toMatchObject({ status: 'failed' });
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });
      const second = await passCheck(user);
      expect(second.result).toMatchObject({ status: 'passed' });
      expect(await checkRow(second.id)).toMatchObject({
        decision: 'manual_review',
        review_reason: 'age_unavailable',
      });
      expect((await status(user)).accountCheck).toBe('checking');
      expect(await accountOf(user.id)).toMatchObject({ status: 'pending_review' });
    });
  },
);
