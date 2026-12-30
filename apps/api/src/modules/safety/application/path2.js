// @ts-check
import { ServiceError, verificationFacePassed } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { DEV_MINOR_FACE, DEV_NO_AGE_FACE, DEV_OTHER_FACE } from '../domain/face.js';

const DAY_MS = 24 * 3600 * 1000;
/** Owner fix 1: tries to save a face template before staff are alerted, and the first wait. */
const TEMPLATE_MAX_ATTEMPTS = 6;
const TEMPLATE_BACKOFF_MS = 60_000;
/** How often, and how long apart, a saver tries the template lock before leaving it to the tick. */
const TEMPLATE_LOCK_TRIES = 20;
const TEMPLATE_LOCK_WAIT_MS = 250;
const UPLOAD_TTL_S = 3600;
/** Phase 32: an open face check is closed as abandoned after this (AWS sessions last 3 minutes). */
const ABANDON_AFTER_MS = 30 * 60 * 1000;
const EXTENSIONS = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

/** AADs bind each sealed image to its owner and role (ADR 0030). */
export const AAD = Object.freeze({
  reference: (/** @type {string} */ userId) => `safety.reference:${userId}`,
  frame: (/** @type {string} */ userId) => `safety.liveness:${userId}`,
  idFront: (/** @type {string} */ userId) => `safety.id_front:${userId}`,
  idBack: (/** @type {string} */ userId) => `safety.id_back:${userId}`,
  // Upload fix (ADR 0146): the selfie of a student-ID sign-up (Path 1) is sealed too.
  selfie: (/** @type {string} */ userId) => `safety.selfie:${userId}`,
});

/**
 * @typedef {object} Path2Settings
 * @property {number} matchSimilarity  FACE_MATCH_SIMILARITY: the 1:1 match must reach it.
 * @property {number} duplicateSimilarity  FACE_DUPLICATE_SIMILARITY: another account this close is flagged.
 * @property {number} livenessMinConfidence  LIVENESS_MIN_CONFIDENCE.
 * @property {number} attemptsPerDay  FACE_CHECK_ATTEMPTS_PER_DAY.
 * @property {number} [sessionsPerDay]  Phase 30: FACE_SESSIONS_PER_DAY, provider errors included.
 * @property {number} [dailyCap]  Phase 32: FACE_DAILY_CAP, live face sessions per UTC day, service-wide.
 * @property {number} [minorAge]  Phase 30: MODERATION_MINOR_AGE; a lower age estimate is held for review.
 * @property {number} [faceSignupMinAgeLow]  Owner fix 3: FACE_SIGNUP_MIN_AGE_LOW; a face sign-up whose estimated age range starts lower goes to a person.
 * @property {number} webLinkTtlMinutes  FACE_WEB_FALLBACK_TTL_MINUTES.
 * @property {number} pendingFrameMaxDays  PENDING_FRAME_MAX_DAYS.
 * @property {number} uploadMaxBytes
 * @property {string} webAppUrl
 */

/**
 * Path 2 verification (Phase 15A, ADR 0032): the reference photo, the live face check with the
 * 1:1 match and the one-face-one-account search, the web fallback link and the student ID's
 * front and back. Every image is sealed with the PII key before it is stored; the plain
 * uploads are deleted at once, and every decryption is logged.
 *
 * Order of the steps (each checked on the server): sign-up with biometric consent → phone →
 * reference photo → face check → ID front and back → moderator review.
 * @param {import('../ports.js').SafetyDeps & { face: import('../ports.js').FaceVerification, pii: import('../../../platform/pii-crypto.js').PiiCrypto, path2: Path2Settings }} deps
 */
export function makePath2(deps) {
  const { useCase, uow, read, identity, media, redis, rateLimiter, clock, face, pii } = deps;
  const newId = /** @type {() => string} */ (deps.newId);
  const settings = deps.path2;
  /** @param {import('../../../platform/use-case.js').CallContext} ctx */
  const userIdOf = (ctx) => /** @type {string} */ (ctx.actor?.userId);
  const { hash, randomToken } = /** @type {NonNullable<typeof deps.tokens>} */ (deps.tokens);

  /**
   * Phase 31 (ADR 0144): whether the phone step is done. A face account's phone rule was
   * enforced when it was created (FACE_SIGNUP_PHONE_REQUIRED at that moment), so its later steps
   * never ask for a phone: changing the setting never leaves anyone stuck. A student-ID (Path 2)
   * sign-up still needs a verified phone.
   * @param {{ phoneVerified?: boolean, verificationMethod?: string } | null | undefined} known
   */
  const phoneStepDone = (known) =>
    Boolean(known?.phoneVerified) || known?.verificationMethod === 'face';

  /**
   * The Path 2 account and its steps so far, or (Phase 15A, ADR 0035) an active account a
   * moderator asked for a face check. Owner rule: a requested check is never matched against
   * the profile photos (they need not show a face). A Path 2 account (`matchPath: 'path2'`) is
   * matched against its sealed reference photo; any other account (`'path1'`) passes liveness
   * only, and a moderator compares the sealed best frame with the profile photos by eye.
   * @param {string} userId
   */
  async function facts(userId) {
    const known = await /** @type {any} */ (identity).verificationFacts(userId);
    if (known?.status === 'active') {
      const request = await read((stores) => stores.cases.activeRequest(userId));
      if (request?.status === 'in_review') {
        throw new ServiceError('CONFLICT', {
          message: 'A moderator is checking your face check. We will let you know.',
        });
      }
      if (request) {
        // Phase 30: a face account is matched against its sealed reference photo, as Path 2.
        const reference =
          known.verificationMethod === 'id_card' || known.verificationMethod === 'face'
            ? await read((stores) => stores.path2.referencePhoto(userId))
            : null;
        return {
          ...known,
          mode: /** @type {const} */ ('request'),
          request,
          matchPath: /** @type {'path1' | 'path2'} */ (reference ? 'path2' : 'path1'),
        };
      }
      // Phase 30 (ADR 0141): a face account adding its student ID takes a fresh live check,
      // matched against its sealed reference photo, then sends both sides of the ID.
      if (known.verificationMethod === 'face') {
        return {
          ...known,
          mode: /** @type {const} */ ('upgrade'),
          request: null,
          matchPath: /** @type {'path1' | 'path2'} */ ('path2'),
        };
      }
    }
    // Phase 30 (ADR 0140): a face sign-up (method `face`) takes the same steps up to the face
    // check, whose pass then activates it (or holds it for a person to check).
    if (
      !known ||
      (known.verificationMethod !== 'id_card' && known.verificationMethod !== 'face') ||
      known.status !== 'pending_review'
    ) {
      throw new ServiceError('FORBIDDEN', {
        message: 'This step is for sign-ups with a student ID that are waiting for review.',
      });
    }
    return {
      ...known,
      mode: /** @type {const} */ ('signup'),
      request: null,
      matchPath: /** @type {'path1' | 'path2'} */ ('path2'),
    };
  }

  /** @param {string} message */
  const missing = (message) => new ServiceError('VERIFICATION_STEP_MISSING', { message });

  /** @param {{ contentType: string, sizeBytes: number }} file */
  const checkFile = (file) => {
    if (file.sizeBytes > settings.uploadMaxBytes) throw new ServiceError('FILE_TOO_LARGE');
    if (!EXTENSIONS.has(file.contentType)) throw new ServiceError('UNSUPPORTED_MEDIA_TYPE');
  };

  /**
   * Upload fix (ADR 0146): one verification image the device will send to the API
   * (`uploadVerificationImage`). Nothing is presigned: the record says which user may send it,
   * the sealed key it will be stored under and the AAD it is sealed with.
   * @param {{ userId: string, key: string, aad: string, apiOrigin?: string }} input
   */
  async function imageSlot({ userId, key, aad, apiOrigin }) {
    const uploadId = newId();
    await redis.set(
      `safety:vimg:${uploadId}`,
      JSON.stringify({ userId, key: `${key}.jpg.enc`, aad, stored: false }),
      'EX',
      UPLOAD_TTL_S,
    );
    return {
      uploadId,
      url: `${apiOrigin ?? 'http://localhost'}/v1/verification/uploads/${uploadId}`,
      method: /** @type {const} */ ('PUT'),
      headers: { 'content-type': 'image/jpeg' },
    };
  }

  /**
   * The sealed key of an image this user sent, or UPLOAD_NOT_UPLOADED (NOT_FOUND for an unknown
   * id or another user's).
   * @param {string | undefined} uploadId @param {string} userId
   */
  async function storedImageKey(uploadId, userId) {
    const raw = uploadId ? await redis.get(`safety:vimg:${uploadId}`) : null;
    const record = raw ? JSON.parse(raw) : null;
    if (!record || record.userId !== userId) throw new ServiceError('NOT_FOUND');
    if (!record.stored || !(await media.privateObjects.exists(record.key))) {
      throw new ServiceError('UPLOAD_NOT_UPLOADED');
    }
    return /** @type {string} */ (record.key);
  }

  /**
   * Upload fix (ADR 0146): stores one verification image sent to the API. Media checks the size
   * and the real type and re-encodes it (upright, no metadata, at most 2048 px); it is sealed
   * here in memory and only the sealed copy is written, to the private bucket. The plain image
   * is never written to storage, disk or logs.
   */
  const storeVerificationImage = useCase(
    'safety.storeVerificationImage',
    /** @param {{ uploadId: string, bytes: unknown }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      const raw = await redis.get(`safety:vimg:${input.uploadId}`);
      const record = raw ? JSON.parse(raw) : null;
      if (!record || record.userId !== userId) throw new ServiceError('NOT_FOUND');
      const jpeg = await media.prepareVerificationImage(input.bytes);
      const sealed = pii.seal(jpeg, record.aad);
      // No plain copy outlives this call: the clean JPEG and the request body are wiped.
      jpeg.fill(0);
      if (Buffer.isBuffer(input.bytes)) input.bytes.fill(0);
      try {
        await media.privateObjects.write(record.key, sealed);
      } catch (error) {
        deps.logger.warn(
          {
            code: 'STORAGE_UNAVAILABLE',
            where: 'safety.storeVerificationImage',
            error: /** @type {any} */ (error)?.name ?? 'Error',
          },
          'verification image not stored',
        );
        throw new ServiceError('STORAGE_UNAVAILABLE', { cause: error });
      }
      await redis.set(
        `safety:vimg:${input.uploadId}`,
        JSON.stringify({ ...record, stored: true }),
        'KEEPTTL',
      );
      return { stored: /** @type {const} */ (true) };
    },
  );

  /**
   * Opens a sealed image and records why, in one transaction.
   * @param {string} key @param {string} aad
   * @param {{ subjectId: string, kind: string, purpose: 'face_match' | 'verification_review', actorType: 'system' | 'staff', actorId?: string | null, reference?: string }} log
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]  Staff views are audited too.
   */
  async function open(key, aad, log, trail = null) {
    const bytes = pii.open(await media.privateObjects.read(key, settings.uploadMaxBytes * 2), aad);
    await uow.run(async ({ stores, emit }) => {
      await stores.path2.logPiiAccess({ ...log, at: clock.now() });
      await recordAudit(emit, trail, {
        action: 'verification.image_viewed',
        targetType: 'verification',
        targetId: log.reference ?? log.subjectId,
      });
    });
    return bytes;
  }

  /**
   * Attempts left today. Phase 30 (owner correction A5): provider errors do not use up an
   * attempt, but every session counts towards FACE_SESSIONS_PER_DAY; at that cap no attempt is
   * left either.
   * @param {string} userId
   */
  const attemptsLeft = async (userId) => {
    const since = new Date(clock.now().getTime() - DAY_MS);
    const [used, sessions] = await read(async (stores) => [
      await stores.path2.faceChecksSince(userId, since, { attemptsOnly: true }),
      await stores.path2.faceChecksSince(userId, since),
    ]);
    if (sessions >= (settings.sessionsPerDay ?? 10)) return 0;
    return Math.max(0, settings.attemptsPerDay - used);
  };

  // --- status -------------------------------------------------------------------------

  const getVerificationStatus = useCase('safety.getVerificationStatus', async (_input, ctx) => {
    const userId = userIdOf(ctx);
    const known = await /** @type {any} */ (identity).verificationFacts(userId);
    const [reference, latest, history] = await read(async (stores) => [
      await stores.path2.referencePhoto(userId),
      await stores.path2.latestFaceCheck(userId),
      await stores.verifications.forUser(userId),
    ]);
    const lastReview = history.at(-1);
    return {
      phoneVerified: Boolean(known?.phoneVerified),
      referencePhoto: Boolean(reference),
      // Phase 30 (ADR 0141): an active face account adding its student ID needs a fresh live
      // check (the sign-up frame is gone), so its old pass does not count here.
      faceCheck:
        known?.status === 'active' &&
        known?.verificationMethod === 'face' &&
        latest?.status === 'passed' &&
        !latest.frameKey
          ? 'none'
          : latest
            ? latest.status
            : 'none',
      faceChecksLeftToday: await attemptsLeft(userId),
      // A review withdrawn with the biometric consent counts as none: verify again.
      idCard:
        lastReview && lastReview.status !== 'withdrawn' && lastReview.path !== 'face'
          ? lastReview.status
          : 'none',
      // Phase 30: a face sign-up held for a person to check ("We're checking your account").
      // The reason is never shown to the user.
      ...(known?.verificationMethod === 'face'
        ? {
            accountCheck: /** @type {'none' | 'checking' | 'passed'} */ (
              known.status === 'active'
                ? 'passed'
                : history.some(
                      (/** @type {any} */ r) => r.path === 'face' && r.status === 'pending',
                    ) || (await read((stores) => stores.path2.pendingTemplateOf(userId)))
                  ? 'checking'
                  : 'none'
            ),
          }
        : {}),
      provider: /** @type {'dev' | 'rekognition'} */ (face.name === 'dev' ? 'dev' : 'rekognition'),
    };
  });

  // --- reference photo ------------------------------------------------------------------

  const createReferencePhotoUpload = useCase(
    'safety.createReferencePhotoUpload',
    /** @param {{ photo: { contentType: string, sizeBytes: number } }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      const known = await facts(userId);
      // The reference photo is the one a moderator checked against the ID: it cannot be
      // replaced to pass a moderator's face check request.
      if (known.mode === 'request' || known.mode === 'upgrade') {
        throw new ServiceError('FORBIDDEN');
      }
      if (!known.biometricConsent) throw missing('Agree to the live face check first.');
      if (!phoneStepDone(known)) throw missing('Verify your phone number first.');
      checkFile(input.photo);
      const id = newId();
      const photo = await imageSlot({
        userId,
        key: `verification/ref/${id}`,
        aad: AAD.reference(userId),
        apiOrigin: /** @type {any} */ (ctx).apiOrigin,
      });
      return {
        uploadId: photo.uploadId,
        photo,
        expiresAt: new Date(clock.now().getTime() + UPLOAD_TTL_S * 1000).toISOString(),
      };
    },
  );

  const submitReferencePhoto = useCase(
    'safety.submitReferencePhoto',
    /** @param {{ uploadId: string }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      const mode = (await facts(userId)).mode;
      if (mode === 'request' || mode === 'upgrade') throw new ServiceError('FORBIDDEN');
      const sealedKey = await storedImageKey(input.uploadId, userId);
      const previous = await uow.run(({ stores }) =>
        stores.path2.setReferencePhoto(userId, {
          objectKey: sealedKey,
          contentType: 'image/jpeg',
          at: clock.now(),
        }),
      );
      if (previous && previous !== sealedKey) await media.privateObjects.remove([previous]);
      await redis.del(`safety:vimg:${input.uploadId}`);
      return { stored: /** @type {const} */ (true) };
    },
  );

  // --- face check -----------------------------------------------------------------------

  /** @param {0 | 1} value */
  const capGauge = (value) =>
    /** @type {any} */ (deps).metrics?.setGauge(
      'vouch_face_cap_reached',
      'Phase 32: 1 while FACE_DAILY_CAP is refusing new face checks (fails closed), else 0.',
      {},
      value,
    );

  /**
   * Phase 32 (ADR 0145): the service-wide bill guard. Counts one session against FACE_DAILY_CAP
   * before AWS is called, for every entry point (sign-up, the phone link, a moderator's request).
   * The counter is an atomic Redis INCR per UTC day; when the key is missing (a new day, or Redis
   * lost its data on a restart) it is first seeded from today's sessions in Postgres, so a restart
   * never resets the day. Redis down fails closed. At the cap: FACE_CHECKS_PAUSED and the
   * `vouch_face_cap_reached` alert; it clears with the first session the next day.
   */
  async function takeFaceBudget() {
    const cap = settings.dailyCap ?? 200;
    const now = clock.now();
    const day = now.toISOString().slice(0, 10);
    const key = `safety:face:cap:${day}`;
    let count;
    try {
      if ((await redis.exists(key)) === 0) {
        const since = new Date(`${day}T00:00:00.000Z`);
        const used = await read((stores) => stores.path2.allFaceChecksSince(since));
        await redis.set(key, String(used), 'EX', 2 * 24 * 3600, 'NX');
      }
      count = await redis.incr(key);
    } catch (err) {
      /** @type {any} */ (deps).logger?.error({ err }, 'face daily cap unavailable; refusing');
      throw new ServiceError('TEMPORARILY_UNAVAILABLE');
    }
    if (count > cap) {
      // Undo this request's count so the number stays the sessions actually started.
      await redis.decr(key).catch(() => {});
      /** @type {any} */ (deps).logger?.warn({ cap }, 'face daily cap reached');
      capGauge(1);
      throw new ServiceError('FACE_CHECKS_PAUSED');
    }
    return key;
  }

  /** @param {string} userId @param {boolean} viaLink */
  async function start(userId, viaLink) {
    const known = await facts(userId);
    if (!known.biometricConsent) throw missing('Agree to the live face check first.');
    // A moderator's request needs no phone step and never a profile photo (ADR 0035).
    if (known.mode === 'signup') {
      if (!phoneStepDone(known)) throw missing('Verify your phone number first.');
      if (!(await read((stores) => stores.path2.referencePhoto(userId)))) {
        throw missing('Add your reference photo first.');
      }
    }
    // Phase 30: a face sign-up already held for a person to check waits for that decision.
    if (known.mode === 'signup' && known.verificationMethod === 'face') {
      const pending = await read((stores) => stores.verifications.pendingFor(userId));
      if (pending) {
        throw new ServiceError('CONFLICT', { message: "We're checking your account." });
      }
    }
    if ((await attemptsLeft(userId)) === 0) throw new ServiceError('FACE_CHECK_LIMIT');
    const budgetKey = await takeFaceBudget();
    let sessionId;
    try {
      ({ sessionId } = await face.createLivenessSession());
    } catch (err) {
      // No session was made (and none is billed): give the count back.
      await redis.decr(budgetKey).catch(() => {});
      throw err;
    }
    capGauge(0);
    const faceCheckId = newId();
    await uow.run(({ stores }) =>
      stores.path2.insertFaceCheck({
        id: faceCheckId,
        userId,
        sessionId,
        viaLink,
        at: clock.now(),
      }),
    );
    return {
      faceCheckId,
      sessionId,
      provider: /** @type {'dev' | 'rekognition'} */ (face.name === 'dev' ? 'dev' : 'rekognition'),
      credentials: await face.clientCredentials(),
    };
  }

  /**
   * Reads the result on the server and decides. Passes only when liveness and the 1:1 match
   * both pass; a possible duplicate account is recorded for the moderator, never refused here.
   * A result is read once: a repeat answers the stored outcome.
   * @param {string} userId @param {string} faceCheckId
   * @param {'pass' | 'spoof' | 'other_face' | 'minor' | 'no_age' | undefined} simulate  Dev provider only.
   */
  async function complete(userId, faceCheckId, simulate) {
    const check = await read((stores) => stores.path2.faceCheck(faceCheckId));
    if (!check || check.userId !== userId) throw new ServiceError('NOT_FOUND');
    if (check.status !== 'started') {
      return { status: check.status, attemptsLeftToday: await attemptsLeft(userId) };
    }
    const known = await facts(userId);
    // The sealed reference photo (Path 2), or none (Path 1: a moderator compares by eye).
    /** @type {Buffer | null} */
    let referenceBytes = null;
    if (known.matchPath === 'path2') {
      const reference = await read((stores) => stores.path2.referencePhoto(userId));
      if (!reference) throw missing('Add your reference photo first.');
      referenceBytes = await open(reference.objectKey, AAD.reference(userId), {
        subjectId: userId,
        kind: 'reference_photo',
        purpose: 'face_match',
        actorType: 'system',
        reference: faceCheckId,
      });
    }
    if (face.name === 'dev') {
      const own = referenceBytes ?? Buffer.from(`VOUCH-DEV-FACE:${userId}`);
      /** @type {any} */ (face).simulate(check.sessionId, {
        spoof: simulate === 'spoof',
        image:
          simulate === 'other_face'
            ? DEV_OTHER_FACE
            : simulate === 'minor'
              ? Buffer.concat([own, DEV_MINOR_FACE])
              : simulate === 'no_age'
                ? Buffer.concat([own, DEV_NO_AGE_FACE])
                : own,
      });
    }

    const faceSignup = known.mode === 'signup' && known.verificationMethod === 'face';
    /** @type {{ status: 'passed' | 'failed', failure: string | null, livenessConfidence: number | null, similarity: number | null, frameKey: string | null, dedupeHits: any[], decision?: 'auto_approved' | 'manual_review' | null, reviewReason?: 'duplicate' | 'banned_face' | 'under_age' | 'age_unavailable' | null }} */
    const outcome = {
      status: 'failed',
      failure: null,
      livenessConfidence: null,
      similarity: null,
      frameKey: null,
      dedupeHits: [],
    };
    /** Phase 32: the frame key reserved on the check (shared by retries of this check). */
    let reservedKey = /** @type {string | null} */ (null);
    /** Phase 30: the age estimate of a face sign-up ('ok', 'minor' or 'unavailable'). */
    let age = /** @type {'ok' | 'minor' | 'unavailable' | null} */ (null);
    try {
      const live = await face.getLivenessResult(check.sessionId);
      outcome.livenessConfidence = live.confidence;
      if (live.status !== 'SUCCEEDED') outcome.failure = 'expired';
      else if (live.confidence < settings.livenessMinConfidence || !live.referenceImage) {
        outcome.failure = 'liveness';
      } else {
        const frame = live.referenceImage;
        // The 1:1 match runs only against the sealed reference photo (Path 2).
        if (referenceBytes) {
          const { similarity } = await face.compareFaces(referenceBytes, frame);
          outcome.similarity = similarity;
          if (similarity < settings.matchSimilarity) outcome.failure = 'no_match';
        }
        if (outcome.failure === null && faceSignup) {
          // Phase 30 (owner correction A5): a failed, denied or empty age estimate never
          // activates: the first is a provider error (try again, no attempt used), a second
          // the same day goes to a person.
          const estimate = face.detectAge
            ? await face.detectAge(frame).catch((/** @type {unknown} */ err) => {
                deps.logger.warn({ err, faceCheckId }, 'face age estimate failed');
                return null;
              })
            : null;
          if (!estimate) {
            const earlier = await read((stores) =>
              stores.path2.ageFailuresSince(userId, new Date(clock.now().getTime() - DAY_MS)),
            );
            if (earlier === 0) {
              outcome.failure = 'provider';
              outcome.reviewReason = 'age_unavailable';
            } else age = 'unavailable';
          } else {
            // Owner fix 3: the whole estimated range must be adult. A range that reaches under
            // FACE_SIGNUP_MIN_AGE_LOW (14–20, 17–25) goes to a person, never refused here.
            age =
              estimate.ageHigh < (settings.minorAge ?? 18) ||
              estimate.ageLow < (settings.faceSignupMinAgeLow ?? 18)
                ? 'minor'
                : 'ok';
          }
        }
        if (outcome.failure === null) {
          const hits = (await face.searchFace(frame, settings.duplicateSimilarity)).filter(
            (h) => h.externalId !== userId,
          );
          const others = [...new Set(hits.map((h) => h.externalId))];
          const banned = new Set(
            others.length > 0
              ? await read((stores) => stores.bans.activeAmong(others, clock.now()))
              : [],
          );
          outcome.dedupeHits = hits.map((h) => ({
            userId: h.externalId,
            similarity: h.similarity,
            banned: banned.has(h.externalId),
          }));
          // Only the best frame is kept, sealed, until the moderator decides (ADR 0032).
          // Phase 32: the key is reserved on the check first, so a restart between this write
          // and the decision leaves a tracked frame (deleted by `abandonTick`), never a lost one.
          const frameKey = await uow.run(({ stores }) =>
            stores.path2.reserveFrame(
              faceCheckId,
              `verification/frames/${faceCheckId}/${newId()}.enc`,
            ),
          );
          if (!frameKey) throw new Error('face check already decided');
          reservedKey = frameKey;
          await media.privateObjects.write(frameKey, pii.seal(frame, AAD.frame(userId)));
          outcome.frameKey = frameKey;
          outcome.status = 'passed';
          if (faceSignup) {
            // Phase 30 (owner decision D3): never activated or refused automatically when a
            // person should look: banned face, possible duplicate, estimated minor, no age.
            outcome.reviewReason = outcome.dedupeHits.some((h) => h.banned)
              ? 'banned_face'
              : outcome.dedupeHits.length > 0
                ? 'duplicate'
                : age === 'minor'
                  ? 'under_age'
                  : age === 'unavailable'
                    ? 'age_unavailable'
                    : null;
            outcome.decision = outcome.reviewReason ? 'manual_review' : 'auto_approved';
          }
        }
      }
    } catch (err) {
      deps.logger.warn({ err, faceCheckId }, 'face check provider error');
      outcome.failure = 'provider';
      outcome.status = 'failed';
      outcome.decision = null;
      outcome.reviewReason = null;
      // Phase 32: a reserved frame is deleted once this failure is recorded (below); another
      // request for the same check may share the key, so it is never deleted before that.
      outcome.frameKey = null;
    }
    const now = clock.now();
    const recorded = await uow.run(async ({ stores }) => {
      const done = await stores.path2.completeFaceCheck(faceCheckId, { ...outcome, at: now });
      if (!done || outcome.status !== 'passed' || !faceSignup) return done;
      // The decision's record is the face check row itself (decision, reason, scores, time),
      // kept with the account; the staff audit log holds staff actions only.
      if (outcome.decision === 'auto_approved') {
        // Owner fix 1: the account is activated only once its face template is saved
        // (`saveTemplate`, retried by the minute tick); the sealed frame stays until then.
        await stores.path2.markTemplatePending(faceCheckId, now);
      } else {
        // Held for a person: the frame moves onto the review; the account stays pending.
        await stores.verifications
          .insert({
            id: newId(),
            userId,
            path: 'face',
            reviewReason: outcome.reviewReason,
            livenessFrameKey: outcome.frameKey,
            faceCheckId,
            faceSimilarity: outcome.similarity,
            livenessConfidence: outcome.livenessConfidence,
            dedupeHits: outcome.dedupeHits,
            imagesSealed: true,
            submittedAt: now,
          })
          .catch((/** @type {any} */ err) => {
            // Already one pending review (unique index): this check's evidence is not needed.
            if (err?.code !== '23505') throw err;
          });
        await stores.path2.releaseFrame(faceCheckId);
      }
      return done;
    });
    if (recorded && reservedKey && outcome.status !== 'passed') {
      await media.privateObjects.remove([reservedKey]).catch((/** @type {unknown} */ err) => {
        deps.logger.warn({ err, faceCheckId }, 'failed face check frame not deleted');
      });
    }
    if (!recorded) {
      // A concurrent request recorded first: its outcome stands. Its frame (the same reserved
      // key) belongs to that outcome, so nothing is deleted here.
      const stored = await read((stores) => stores.path2.faceCheck(faceCheckId));
      return { status: stored.status, attemptsLeftToday: await attemptsLeft(userId) };
    }
    if (recorded && faceSignup && outcome.decision === 'auto_approved') {
      // First try now; a failure is recorded and retried by the tick (never lost).
      await saveTemplate(faceCheckId);
    }
    if (known.mode === 'request' && outcome.status === 'passed') {
      // Path 2: the request is met and the profile is shown again. Path 1: the frame waits for
      // a moderator, and the profile stays hidden until they pass it (ADR 0035).
      await /** @type {any} */ (deps).casesFlow.flow.closeRequest(userId, {
        passed: true,
        faceCheckId,
        frameKey: outcome.frameKey,
        matchPath: known.matchPath,
      });
    }
    return { status: outcome.status, attemptsLeftToday: await attemptsLeft(userId) };
  }

  const startFaceCheck = useCase('safety.startFaceCheck', async (_input, ctx) =>
    start(userIdOf(ctx), false),
  );

  const completeFaceCheck = useCase(
    'safety.completeFaceCheck',
    /** @param {{ id: string, simulate?: 'pass' | 'spoof' | 'other_face' | 'minor' | 'no_age' }} input */
    async (input, ctx) => complete(userIdOf(ctx), input.id, input.simulate),
  );

  // --- web fallback link ----------------------------------------------------------------

  const createFaceCheckWebLink = useCase('safety.createFaceCheckWebLink', async (_input, ctx) => {
    const userId = userIdOf(ctx);
    const known = await facts(userId);
    if (!known.biometricConsent) throw missing('Agree to the live face check first.');
    // A moderator's request (an active account) needs no phone step (ADR 0035).
    if (known.mode !== 'request' && !phoneStepDone(known)) {
      throw missing('Verify your phone number first.');
    }
    if ((await attemptsLeft(userId)) === 0) throw new ServiceError('FACE_CHECK_LIMIT');
    const token = randomToken();
    const expiresAt = new Date(clock.now().getTime() + settings.webLinkTtlMinutes * 60_000);
    await uow.run(({ stores }) =>
      stores.path2.insertLink({ tokenHash: hash(token), userId, at: clock.now(), expiresAt }),
    );
    const url = new URL('/verify/face', settings.webAppUrl);
    url.hash = `token=${token}`;
    return { url: url.toString(), expiresAt: expiresAt.toISOString() };
  });

  /** @param {string} ip */
  const limitIp = (ip) =>
    rateLimiter.hit([{ key: `safety:facelink:ip:${ip}`, max: 30, windowMs: 3600_000 }], {
      failClosed: true,
    });

  /** A link that is unused and unexpired. @param {any} stores @param {string} token */
  async function usableLink(stores, token) {
    const link = await stores.path2.linkForUpdate(hash(token));
    if (!link || link.usedAt || link.expiresAt <= clock.now()) {
      throw new ServiceError('SECURITY_LINK_INVALID');
    }
    return link;
  }

  const startFaceCheckFromLink = useCase(
    'safety.startFaceCheckFromLink',
    /** @param {{ token: string }} input */
    async (input, ctx) => {
      await limitIp(ctx.ip ?? 'unknown');
      // A link starts exactly one attempt.
      const link = await uow.run(async ({ stores }) => {
        const found = await usableLink(stores, input.token);
        if (found.faceCheckId) throw new ServiceError('SECURITY_LINK_INVALID');
        return found;
      });
      // Phase 32 (attacker review): two requests with the same link at the same moment must
      // not open two AWS sessions. One claim per link (fail closed); released if the start fails.
      const claim = `safety:facelink:claim:${hash(input.token)}`;
      let claimed;
      try {
        claimed = await redis.set(claim, '1', 'EX', 600, 'NX');
      } catch (err) {
        deps.logger.error({ err }, 'face link claim unavailable; refusing');
        throw new ServiceError('TEMPORARILY_UNAVAILABLE');
      }
      if (claimed !== 'OK') throw new ServiceError('SECURITY_LINK_INVALID');
      let started;
      try {
        started = await start(link.userId, true);
      } catch (err) {
        await redis.del(claim).catch(() => {});
        throw err;
      }
      await uow.run(({ stores }) =>
        stores.path2.attachLink(hash(input.token), started.faceCheckId),
      );
      return started;
    },
    { authz: 'public' },
  );

  const completeFaceCheckFromLink = useCase(
    'safety.completeFaceCheckFromLink',
    /** @param {{ token: string, faceCheckId: string, simulate?: 'pass' | 'spoof' | 'other_face' | 'minor' | 'no_age' }} input */
    async (input, ctx) => {
      await limitIp(ctx.ip ?? 'unknown');
      const link = await uow.run(async ({ stores }) => {
        const found = await usableLink(stores, input.token);
        if (found.faceCheckId !== input.faceCheckId)
          throw new ServiceError('SECURITY_LINK_INVALID');
        await stores.path2.useLink(hash(input.token), clock.now());
        return found;
      });
      return complete(link.userId, input.faceCheckId, input.simulate);
    },
    { authz: 'public' },
  );

  // --- ID front and back ----------------------------------------------------------------

  const createIdDocumentUploads = useCase(
    'safety.createIdDocumentUploads',
    /** @param {{ front: { contentType: string, sizeBytes: number }, back: { contentType: string, sizeBytes: number } }} input */
    async (input, ctx) => {
      const userId = userIdOf(ctx);
      const known = await facts(userId);
      if (known.mode === 'request') throw new ServiceError('FORBIDDEN');
      const latest = await read((stores) => stores.path2.latestFaceCheck(userId));
      if (latest?.status !== 'passed' || !latest.frameKey) {
        throw missing('Finish the live face check first.');
      }
      if (await read((stores) => stores.verifications.pendingFor(userId))) {
        throw new ServiceError('CONFLICT', { message: 'Your ID is already being reviewed.' });
      }
      checkFile(input.front);
      checkFile(input.back);
      const submissionId = newId();
      const apiOrigin = /** @type {any} */ (ctx).apiOrigin;
      const front = await imageSlot({
        userId,
        key: `verification/${submissionId}/id`,
        aad: AAD.idFront(userId),
        apiOrigin,
      });
      const back = await imageSlot({
        userId,
        key: `verification/${submissionId}/id-back`,
        aad: AAD.idBack(userId),
        apiOrigin,
      });
      await redis.set(
        `safety:idcard:${submissionId}`,
        JSON.stringify({
          userId,
          frontUploadId: front.uploadId,
          backUploadId: back.uploadId,
          path: known.mode === 'upgrade' ? 'face_upgrade' : 'path2',
          faceCheckId: latest.id,
        }),
        'EX',
        UPLOAD_TTL_S,
      );
      return {
        submissionId,
        front,
        back,
        expiresAt: new Date(clock.now().getTime() + UPLOAD_TTL_S * 1000).toISOString(),
      };
    },
  );

  /**
   * The review row of a Path 2 submission: seals both sides of the ID and moves the passed
   * check's frame and scores onto the review. Called by `submitIdCard`.
   * @param {{ userId: string, frontUploadId?: string, backUploadId?: string, faceCheckId: string, path?: string }} submission
   */
  async function sealSubmission(submission) {
    const { userId } = submission;
    // Upload fix (ADR 0146): both sides were sealed as they arrived.
    const idImageKey = await storedImageKey(submission.frontUploadId, userId);
    const idBackImageKey = await storedImageKey(submission.backUploadId, userId);
    const check = await read((stores) => stores.path2.faceCheck(submission.faceCheckId));
    if (check?.status !== 'passed' || !check.frameKey) {
      throw missing('Finish the live face check first.');
    }
    return {
      path: submission.path === 'face_upgrade' ? 'face_upgrade' : 'path2',
      idImageKey,
      idBackImageKey,
      selfieImageKey: null,
      livenessFrameKey: check.frameKey,
      faceCheckId: check.id,
      faceSimilarity: check.similarity === null ? null : Number(check.similarity),
      livenessConfidence:
        check.livenessConfidence === null ? null : Number(check.livenessConfidence),
      dedupeHits: check.dedupeHits ?? [],
      imagesSealed: true,
    };
  }

  /** What the moderator sees for a Path 2 review (no images; those are fetched one by one). @param {any} row */
  async function reviewExtras(row) {
    if (row.path !== 'path2' && row.path !== 'face' && row.path !== 'face_upgrade') {
      return {
        path: /** @type {const} */ ('id_card'),
        images: /** @type {const} */ ([
          ...(row.idImageKey ? ['id_front'] : []),
          ...(row.selfieImageKey ? ['selfie'] : []),
        ]),
        possibleBanEvasion: false,
      };
    }
    const known = await /** @type {any} */ (identity).verificationFacts(row.userId);
    const [reference, collegeName] = await read(async (stores) => [
      await stores.path2.referencePhoto(row.userId),
      known ? await stores.path2.collegeName(known.collegeId) : null,
    ]);
    const hits = /** @type {{ userId: string, similarity: number, banned: boolean }[]} */ (
      row.dedupeHits ?? []
    );
    const users = await identity.getUsersByIds(hits.map((h) => h.userId));
    const pub = new Map(users.map((u) => [u.id, u.publicId]));
    // Whether each same-face account is banned now (a ban may start or end after the check).
    const banned = new Set(
      hits.length > 0
        ? await read((stores) =>
            stores.bans.activeAmong(
              hits.map((h) => h.userId),
              clock.now(),
            ),
          )
        : [],
    );
    const age = known?.birthDate
      ? Math.floor(
          (clock.now().getTime() - Date.parse(`${known.birthDate}T00:00:00Z`)) /
            (365.2425 * DAY_MS),
        )
      : null;
    return {
      path: /** @type {'path2' | 'face' | 'face_upgrade'} */ (row.path),
      ...(row.path === 'face' ? { reviewReason: row.reviewReason ?? null } : {}),
      // Phase 30 (A3): the claimed college is for the moderator to confirm, never shown as fact.
      ...(row.path === 'face' || row.path === 'face_upgrade'
        ? {
            claimedCollegeId: known?.collegeId ?? null,
            claimedCollegeName: collegeName,
            confirmedCollegeId: row.confirmedCollegeId ?? null,
          }
        : {}),
      ...(row.path === 'face_upgrade'
        ? { confirmCollege: (row.status ?? 'pending') === 'pending' }
        : {}),
      images: [
        ...(row.idImageKey ? ['id_front'] : []),
        ...(row.idBackImageKey ? ['id_back'] : []),
        ...(reference ? ['reference'] : []),
        ...(row.livenessFrameKey ? ['liveness'] : []),
      ],
      faceMatch: row.faceSimilarity === null ? null : Number(row.faceSimilarity),
      livenessConfidence: row.livenessConfidence === null ? null : Number(row.livenessConfidence),
      phoneVerified: Boolean(known?.phoneVerified),
      stated: { collegeName, gradYear: known?.gradYear ?? null, age },
      possibleDuplicates: hits.map((h) => ({
        userId: pub.get(h.userId) ?? null,
        similarity: h.similarity,
        banned: banned.has(h.userId),
      })),
      // Owner rule: shown at the top of the review; approval needs a written override.
      possibleBanEvasion: banned.size > 0,
      banEvasionOverride: row.banEvasionOverrideReason
        ? {
            reason: row.banEvasionOverrideReason,
            at: (row.decidedAt ?? clock.now()).toISOString(),
          }
        : null,
    };
  }

  /**
   * One image of a review for the moderator, decrypted and logged (ADR 0030).
   * @param {string} reviewId
   * @param {'id_front' | 'id_back' | 'selfie' | 'reference' | 'liveness'} kind
   * @param {string} staffId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function verificationImage(reviewId, kind, staffId, trail = null) {
    const row = await read((stores) => stores.verifications.find(reviewId));
    if (!row) throw new ServiceError('NOT_FOUND');
    const reference =
      kind === 'reference' ? await read((stores) => stores.path2.referencePhoto(row.userId)) : null;
    const choice = new Map([
      ['id_front', { key: row.idImageKey, aad: AAD.idFront(row.userId), sealed: row.imagesSealed }],
      ['id_back', { key: row.idBackImageKey, aad: AAD.idBack(row.userId), sealed: true }],
      [
        'selfie',
        { key: row.selfieImageKey, aad: AAD.selfie(row.userId), sealed: row.imagesSealed },
      ],
      [
        'reference',
        { key: reference?.objectKey ?? null, aad: AAD.reference(row.userId), sealed: true },
      ],
      ['liveness', { key: row.livenessFrameKey, aad: AAD.frame(row.userId), sealed: true }],
    ]).get(kind);
    if (!choice?.key) throw new ServiceError('NOT_FOUND');
    const log = {
      subjectId: row.userId,
      kind,
      purpose: /** @type {const} */ ('verification_review'),
      actorType: /** @type {const} */ ('staff'),
      actorId: staffId,
      reference: reviewId,
    };
    const bytes = choice.sealed
      ? await open(choice.key, choice.aad, log, trail)
      : await media.privateObjects.read(choice.key, settings.uploadMaxBytes);
    return { contentType: sniff(bytes), base64: bytes.toString('base64') };
  }

  /**
   * The sealed best frame of a moderator's face check request, for the moderator (ADR 0035).
   * Decrypted, logged in the PII access log and audited.
   * @param {string} frameKey @param {string} userId
   * @param {{ staffId: string, reference: string, trail: import('../../../platform/uow.js').AuditTrail | null }} who
   */
  async function openFrame(frameKey, userId, { staffId, reference, trail }) {
    const bytes = await open(
      frameKey,
      AAD.frame(userId),
      {
        subjectId: userId,
        kind: 'liveness',
        purpose: 'verification_review',
        actorType: 'staff',
        actorId: staffId,
        reference,
      },
      trail,
    );
    return { contentType: sniff(bytes), base64: bytes.toString('base64') };
  }

  /**
   * After a decision: an approved Path 2 face joins the collection (one face, one account);
   * the liveness frame is deleted either way.
   * @param {any} row @param {'approved' | 'rejected'} status
   */
  async function afterDecision(row, status) {
    // Phase 30: a face sign-up held for review is indexed on approval too.
    if (!['path2', 'face', 'face_upgrade'].includes(row.path) || !row.livenessFrameKey) return;
    // A face upgrade's account already has its template (one face, one account).
    const hasTemplate =
      row.path === 'face_upgrade' &&
      (await read((stores) => stores.path2.templatesOf(row.userId))).length > 0;
    if (status === 'approved' && !hasTemplate) {
      const frame = await open(row.livenessFrameKey, AAD.frame(row.userId), {
        subjectId: row.userId,
        kind: 'liveness_frame',
        purpose: 'face_match',
        actorType: 'system',
        reference: row.id,
      });
      const { faceId } = await face.indexFace(frame, row.userId);
      await uow.run(({ stores }) =>
        stores.path2.insertTemplate({ faceId, userId: row.userId, at: clock.now() }),
      );
    }
    await media.privateObjects.remove([row.livenessFrameKey]);
    await uow.run(async ({ stores }) => {
      await stores.verifications.clearFrame(row.id);
      if (row.faceCheckId) await stores.path2.releaseFrame(row.faceCheckId);
    });
  }

  /**
   * Phase 30 (ADR 0140, owner fix 1): saves the face template of an automatically approved
   * face sign-up, then activates the account (`verification.face_passed.v1` in the same
   * transaction). Durable and idempotent:
   * - The state is on the face check row (`template_status`), so a crash at any point leaves
   *   it `pending` and the minute tick tries again; the sealed frame is kept until the template
   *   is saved.
   * - One saver at a time, for every account (an advisory lock held while the collection is
   *   searched and the face is indexed), so two accounts with the same face finishing at the
   *   same moment cannot both be activated: the second finds the first and goes to a person.
   * - A face already in the collection under this account (indexed, then a crash before the
   *   row was written) is adopted, never indexed twice: one template per account.
   * - A failure is recorded with a backoff; after the last try the check is `failed`, staff
   *   are alerted (`vouch_face_templates_failed`) and can retry from the admin panel.
   * @param {string} faceCheckId
   * @returns {Promise<'saved' | 'review' | 'retry' | 'failed' | 'skipped'>}
   */
  async function saveTemplate(faceCheckId) {
    const head = await read((stores) => stores.path2.faceCheck(faceCheckId));
    if (!head || head.templateStatus !== 'pending' || !head.frameKey) return 'skipped';
    const userId = /** @type {string} */ (head.userId);
    try {
      // Opened before the transaction: opening logs the access in its own transaction, which
      // must not wait behind the lock below.
      const frame = await open(head.frameKey, AAD.frame(userId), {
        subjectId: userId,
        kind: 'liveness_frame',
        purpose: 'face_match',
        actorType: 'system',
        reference: faceCheckId,
      });
      /** @type {'saved' | 'review' | 'skipped' | 'busy'} */
      let result = 'busy';
      for (let tries = 0; tries < TEMPLATE_LOCK_TRIES && result === 'busy'; tries += 1) {
        if (tries > 0) await new Promise((r) => setTimeout(r, TEMPLATE_LOCK_WAIT_MS));
        result = await uow.run(async ({ stores, emit }) => {
          // One saver at a time; never waits inside the database (no timeouts, no pile-up).
          if (!(await stores.path2.tryLockTemplates())) return 'busy';
          const check = await stores.path2.templateCheckForUpdate(faceCheckId);
          if (!check || check.templateStatus !== 'pending' || check.frameKey !== head.frameKey) {
            return 'skipped';
          }
          const kept = await stores.path2.templatesOf(userId);
          const hits = await face.searchFace(frame, settings.duplicateSimilarity);
          const own = hits.filter((h) => h.externalId === userId);
          const others = hits.filter((h) => h.externalId !== userId);
          if (kept.length === 0 && others.length > 0) {
            // Another account with this face was saved first: a person decides (never refused).
            const ids = [...new Set(others.map((h) => h.externalId))];
            const banned = new Set(await stores.bans.activeAmong(ids, clock.now()));
            const dedupeHits = others.map((h) => ({
              userId: h.externalId,
              similarity: h.similarity,
              banned: banned.has(h.externalId),
            }));
            const reviewReason = dedupeHits.some((h) => h.banned) ? 'banned_face' : 'duplicate';
            await stores.verifications
              .insert({
                id: newId(),
                userId,
                path: 'face',
                reviewReason,
                livenessFrameKey: check.frameKey,
                faceCheckId,
                faceSimilarity: check.similarity,
                livenessConfidence: check.livenessConfidence,
                dedupeHits,
                imagesSealed: true,
                submittedAt: clock.now(),
              })
              .catch((/** @type {any} */ err) => {
                if (err?.code !== '23505') throw err;
              });
            await stores.path2.templateDropped(faceCheckId, reviewReason);
            await stores.path2.releaseFrame(faceCheckId);
            return 'review';
          }
          if (kept.length === 0) {
            // Adopt a face indexed before a crash; otherwise index it now (once).
            const faceId = own[0]?.faceId ?? (await face.indexFace(frame, userId)).faceId;
            await stores.path2.insertTemplate({ faceId, userId, at: clock.now() });
            for (const extra of own.slice(1)) await face.deleteFace(extra.faceId);
          }
          await stores.path2.templateSaved(faceCheckId);
          // Identity activates the account; profiles re-checks the main photo (outbox, once).
          await emit(verificationFacePassed, {
            userId,
            faceCheckId,
            decidedAt: new Date(check.completedAt ?? clock.now()).toISOString(),
          });
          return 'saved';
        });
      }
      // Still busy: another saver held the lock throughout; the tick tries again (not a failure).
      if (result === 'busy') return 'retry';
      if (result === 'saved') {
        // The template is saved: the frame goes (retention removes it if this fails).
        await media.privateObjects
          .remove([head.frameKey])
          .then(() => uow.run(({ stores }) => stores.path2.releaseFrame(faceCheckId)))
          .catch((/** @type {unknown} */ err) =>
            deps.logger.warn({ err, faceCheckId }, 'face frame removal after template failed'),
          );
      }
      return result;
    } catch (err) {
      const attempts = Number(head.templateAttempts ?? 0) + 1;
      const failed = attempts >= TEMPLATE_MAX_ATTEMPTS;
      const nextAt = new Date(clock.now().getTime() + TEMPLATE_BACKOFF_MS * 2 ** (attempts - 1));
      const name = err instanceof Error ? err.name : 'Error';
      await uow.run(({ stores }) =>
        stores.path2.templateFailed(faceCheckId, { error: name.slice(0, 200), nextAt, failed }),
      );
      deps.logger[failed ? 'error' : 'warn'](
        { err, faceCheckId, attempts },
        failed ? 'face template not saved; staff alerted' : 'face template not saved; will retry',
      );
      return failed ? 'failed' : 'retry';
    }
  }

  /**
   * The minute tick (owner fix 1): saves due templates and publishes the alert gauges.
   * @returns {Promise<{ tried: number, saved: number, pending: number, failed: number }>}
   */
  /**
   * Phase 32 (ADR 0145): closes checks whose result was never read after
   * `ABANDON_AFTER_MS` (the page was closed, or the server slept or restarted mid-check), so
   * nobody is stuck: the check is not a used attempt, any reserved frame is deleted, and the
   * person simply starts a new check. Nobody is activated by it (only `complete` activates).
   */
  async function abandonTick() {
    const cutoff = new Date(clock.now().getTime() - ABANDON_AFTER_MS);
    const open = await read((stores) => stores.path2.abandonedChecks(cutoff, 200));
    let closed = 0;
    for (const row of open) {
      const done = await uow.run(({ stores }) => stores.path2.abandonCheck(row.id, clock.now()));
      if (!done) continue;
      closed += 1;
      if (row.frameKey) await media.privateObjects.remove([row.frameKey]).catch(() => {});
    }
    return { closed };
  }

  async function templateTick() {
    await abandonTick().catch((/** @type {unknown} */ err) => {
      deps.logger.warn({ err }, 'abandoned face checks not closed');
    });
    const due = await read((stores) => stores.path2.templatesDue(clock.now(), 50));
    let saved = 0;
    for (const id of due) if ((await saveTemplate(id)) === 'saved') saved += 1;
    const counts = await read((stores) => stores.path2.templateCounts());
    const metrics = /** @type {any} */ (deps).metrics;
    metrics?.setGauge(
      'vouch_face_templates_pending',
      'Phase 30: approved face sign-ups waiting for their face template (account not active yet).',
      {},
      counts.pending,
    );
    metrics?.setGauge(
      'vouch_face_templates_failed',
      'Phase 30: face templates that failed every retry; staff must retry them (alert).',
      {},
      counts.failed,
    );
    // Phase 32: every held account (face sign-up, duplicate, age, student-ID) waits for a
    // moderator; the alert fires when the oldest has waited 30 minutes.
    const waiting = await read((stores) => stores.verifications.pendingStats(clock.now()));
    metrics?.setGauge(
      'vouch_verification_reviews_pending',
      'Phase 32: accounts held in Verification reviews, waiting for a moderator.',
      {},
      waiting.pending,
    );
    metrics?.setGauge(
      'vouch_verification_review_oldest_seconds',
      'Phase 32: how long the oldest held account has waited for a moderator (0 when none).',
      {},
      waiting.oldestSeconds,
    );
    return { tried: due.length, saved, ...counts };
  }

  /**
   * Staff: the face checks whose template failed every retry (no images, no personal data).
   * @param {{ limit?: number }} [q]
   */
  async function listFailedTemplates(q = {}) {
    const rows = await read((stores) => stores.path2.failedTemplates(q.limit ?? 50));
    const users = await /** @type {any} */ (identity).getUsersByIds?.(
      rows.map((/** @type {any} */ r) => r.userId),
    );
    const publicIds = new Map(
      (users ?? []).map((/** @type {any} */ u) => [u.id, u.publicId ?? null]),
    );
    return {
      items: rows.map((/** @type {any} */ r) => ({
        faceCheckId: r.id,
        userPublicId: publicIds.get(r.userId) ?? null,
        attempts: Number(r.templateAttempts),
        error: r.templateError ?? null,
        approvedAt: new Date(r.completedAt).toISOString(),
      })),
    };
  }

  /**
   * Staff: tries a failed template again (now, then the usual retries). Safe to repeat.
   * @param {string} faceCheckId @param {any} [trail]  The staff audit trail.
   */
  async function retryFailedTemplate(faceCheckId, trail) {
    const reset = await uow.run(async ({ stores, emit }) => {
      const done = await stores.path2.retryTemplate(faceCheckId, clock.now());
      if (done && trail) {
        await recordAudit(emit, trail, {
          action: 'verification.face_template_retried',
          targetType: 'verification',
          targetId: faceCheckId,
        });
      }
      return done;
    });
    if (!reset) {
      const check = await read((stores) => stores.path2.faceCheck(faceCheckId));
      if (!check?.templateStatus) throw new ServiceError('NOT_FOUND');
      return { status: /** @type {string} */ (check.templateStatus) };
    }
    const result = await saveTemplate(faceCheckId);
    return { status: result === 'saved' ? 'saved' : result === 'review' ? 'review' : 'pending' };
  }

  /** `user.unbanned.v1`: a lifted ban (or a won appeal) deletes the kept face templates. @param {{ userId: string }} payload */
  async function onUnbanned({ userId }) {
    // Under a legal hold the template stays until the hold is released (ADR 0036).
    if ((await /** @type {any} */ (identity).activeLegalHolds(userId)).length > 0) return;
    const ids = await read((stores) => stores.path2.templatesOf(userId));
    for (const id of ids) await face.deleteFace(id);
    await uow.run(({ stores }) => stores.path2.removeTemplates(ids));
  }

  /**
   * `user.biometric_withdrawn.v1` (ADR 0032): deletes the face template, reference photo and
   * face checks. Under a legal hold nothing is deleted until the hold is released (ADR 0036).
   * @param {{ userId: string }} payload
   */
  async function onBiometricWithdrawn({ userId }) {
    const holds = await /** @type {any} */ (identity).activeLegalHolds(userId);
    if (holds.length > 0) {
      deps.logger.warn({ userId }, 'biometric withdrawal kept under a legal hold');
      return;
    }
    const { faceIds, objectKeys } = await uow.run(({ stores }) =>
      stores.path2.withdrawBiometrics(userId),
    );
    for (const id of faceIds) await face.deleteFace(id);
    if (objectKeys.length > 0) await media.privateObjects.remove(objectKeys);
  }

  /** Deletes face templates the erasure handed back (not banned). @param {readonly string[]} faceIds */
  async function deleteFaces(faceIds) {
    for (const id of faceIds) await face.deleteFace(id);
  }

  /** Nightly: frames of checks never submitted go after PENDING_FRAME_MAX_DAYS; old links go. */
  async function retention() {
    const cutoff = new Date(clock.now().getTime() - settings.pendingFrameMaxDays * DAY_MS);
    const stale = await read((stores) => stores.path2.staleFrames(cutoff, 500));
    await media.privateObjects.remove(stale.map((/** @type {any} */ r) => r.frameKey));
    await uow.run(async ({ stores }) => {
      for (const r of stale) await stores.path2.releaseFrame(r.id);
      await stores.cases.releaseRequestFrames(stale.map((/** @type {any} */ r) => r.frameKey));
      await stores.path2.purgeLinks(new Date(clock.now().getTime() - DAY_MS));
    });
    return { frames: stale.length };
  }

  return {
    getVerificationStatus,
    createReferencePhotoUpload,
    submitReferencePhoto,
    startFaceCheck,
    completeFaceCheck,
    createFaceCheckWebLink,
    startFaceCheckFromLink,
    completeFaceCheckFromLink,
    createIdDocumentUploads,
    sealSubmission,
    imageSlot,
    storedImageKey,
    storeVerificationImage,
    reviewExtras,
    verificationImage,
    openFrame,
    afterDecision,
    onUnbanned,
    onBiometricWithdrawn,
    deleteFaces,
    path2Retention: retention,
    // Owner fix 1: the face template of an automatic approval, saved before activation.
    saveTemplate,
    templateTick,
    abandonTick,
    listFailedTemplates,
    retryFailedTemplate,
  };
}

/** The image type from its first bytes (never trusted from the upload). @param {Buffer} bytes */
function sniff(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return /** @type {const} */ ('image/jpeg');
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return /** @type {const} */ ('image/png');
  return /** @type {const} */ ('image/webp');
}
