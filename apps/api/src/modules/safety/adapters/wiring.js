// @ts-check
import { createHash, randomBytes } from 'node:crypto';
import { makeSafetyExport } from '../application/export.js';
import { PIPELINES } from '@vouch/contracts';
import { makeBans, makeBlocks } from '../application/blocks.js';
import { CONTENT_CHECKS, imageModerationStep } from '../application/content-checks.js';
import { makeModeration, REPORT_EVIDENCE } from '../application/moderation.js';
import { makePath2 } from '../application/path2.js';
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { createDevFaceVerification } from './face/dev.js';
import { createRekognitionFaceVerification } from './face/rekognition.js';
import { createDevModeration } from './moderation/dev.js';
import { createRekognitionModeration } from './moderation/rekognition.js';
import { createSafetyStores } from './pg/stores.js';
import { createBlockCache } from './redis/block-cache.js';

const definedOn = new WeakSet();

/**
 * @param {import('../../../platform/config.js').Config} config
 * @returns {import('../ports.js').ModerationProvider}
 */
function moderationProvider(config) {
  if (config.MODERATION_PROVIDER === 'dev') return createDevModeration();
  if (config.MODERATION_PROVIDER === 'rekognition') {
    return createRekognitionModeration({
      region: config.MODERATION_AWS_REGION,
      accessKeyId: String(config.MODERATION_AWS_ACCESS_KEY_ID),
      secretAccessKey: String(config.MODERATION_API_KEY),
      endpoint: config.MODERATION_ENDPOINT,
      minConfidence: config.MODERATION_REVIEW_CONFIDENCE,
      faceAgeCheck: config.MODERATION_FACE_AGE_CHECK,
    });
  }
  throw new Error(`MODERATION_PROVIDER ${config.MODERATION_PROVIDER} is not supported`);
}

/**
 * The face verification provider (ADR 0032): Rekognition with the owner's `vouch-face` key,
 * the deterministic dev adapter otherwise (refused in production by the env contract).
 * @param {import('../../../platform/config.js').Config} config
 * @returns {import('../ports.js').FaceVerification}
 */
function faceProvider(config) {
  if (config.FACE_PROVIDER === 'rekognition') {
    return createRekognitionFaceVerification({
      region: config.FACE_AWS_REGION ?? 'ap-south-1',
      accessKeyId: String(config.FACE_AWS_ACCESS_KEY_ID),
      secretAccessKey: String(config.FACE_AWS_SECRET_ACCESS_KEY),
      collectionId: config.FACE_COLLECTION_ID ?? 'vouch-faces',
      clientRoleArn: String(config.FACE_LIVENESS_CLIENT_ROLE_ARN),
      ...(config.FACE_ENDPOINT ? { endpoint: config.FACE_ENDPOINT } : {}),
    });
  }
  return createDevFaceVerification();
}

/**
 * Builds safety's dependencies and defines the chain it owns.
 * @param {any} ctx  Registry context; optional `overrides.safety.moderation`.
 * @returns {import('../ports.js').SafetyDeps}
 */
export function buildSafetyDeps(ctx) {
  const { config, db, redis, clock, logger, pipelines } = ctx;
  if (!definedOn.has(pipelines)) {
    for (const name of [CONTENT_CHECKS, REPORT_EVIDENCE]) {
      const definition = new Map(Object.entries(PIPELINES)).get(name);
      if (!definition) throw new Error(`pipeline ${name} is not in the contracts`);
      pipelines.define(name, {
        failClosed: definition.failClosed,
        stepTimeoutMs: definition.stepTimeoutMs,
      });
    }
    definedOn.add(pipelines);
  }
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('safety', createSafetyStores),
    read: (fn) => db.read('safety', (/** @type {any} */ tx) => fn(createSafetyStores(tx))),
    storesFor: createSafetyStores,
    blockCache: createBlockCache({ redis: redis.command }),
    identity: ctx.deps.identity,
    profiles: ctx.deps.profiles,
    media: ctx.deps.media,
    pipelines,
    rateLimiter: ctx.rateLimiter,
    redis: redis.command,
    newId: ctx.newId,
    settings: {
      autohideReporters: config.REPORT_AUTOHIDE_REPORTERS,
      autohideDays: config.REPORT_AUTOHIDE_DAYS,
      reportsPerDay: config.REPORTS_PER_DAY,
      rejectionsForReview: config.PHOTO_REJECTIONS_FOR_REVIEW,
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
    },
    moderation: ctx.overrides?.safety?.moderation ?? moderationProvider(config),
    thresholds: {
      rejectConfidence: config.MODERATION_REJECT_CONFIDENCE,
      reviewConfidence: config.MODERATION_REVIEW_CONFIDENCE,
      minorAge: config.MODERATION_MINOR_AGE,
    },
    clock,
    logger: logger.child({ module: 'safety' }),
    // Phase 15A, Path 2 (ADR 0032).
    face: ctx.overrides?.safety?.face ?? faceProvider(config),
    tokens: {
      randomToken: () => randomBytes(32).toString('base64url'),
      hash: (token) => createHash('sha256').update(token).digest(),
    },
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    path2: {
      matchSimilarity: config.FACE_MATCH_SIMILARITY ?? 95,
      duplicateSimilarity: config.FACE_DUPLICATE_SIMILARITY ?? 90,
      livenessMinConfidence: config.LIVENESS_MIN_CONFIDENCE ?? 90,
      attemptsPerDay: config.FACE_CHECK_ATTEMPTS_PER_DAY ?? 3,
      webLinkTtlMinutes: config.FACE_WEB_FALLBACK_TTL_MINUTES ?? 15,
      pendingFrameMaxDays: config.PENDING_FRAME_MAX_DAYS ?? 30,
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
      webAppUrl: config.WEB_APP_URL ?? config.CORS_ORIGINS?.at(0) ?? 'http://localhost:5173',
    },
  };
}

/** @param {import('../ports.js').SafetyDeps} deps */
export function buildSafetyHandlers(deps) {
  const blocks = makeBlocks(deps);
  const path2Flow = makePath2(/** @type {any} */ (deps));
  /** @type {any} */ (deps).path2Flow = path2Flow;
  return {
    ...path2Flow,
    ...blocks,
    bans: makeBans(deps),
    contentStep: imageModerationStep(deps),
    ...withImages(makeModeration(/** @type {any} */ (deps)), path2Flow),
    exportFor: makeSafetyExport(deps),
    /**
     * `user.deleted.v1`: erases the user's blocks, ID-card reviews and images, and offence
     * counts. Reports stay as moderation records (1 year after close); an active ban stays so
     * the account cannot come back.
     * @param {{ userId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    eraseUser: async ({ userId }, { tx }) => {
      const { others, imageKeys, faceIds } = await deps.storesFor(tx).erasure.eraseUser(userId);
      await /** @type {any} */ (deps).media.privateObjects.remove(imageKeys);
      await path2Flow.deleteFaces(faceIds ?? []);
      for (const other of others) await deps.blockCache.forget(userId, other).catch(() => {});
    },
  };
}

/**
 * Adds the Path 2 image view to the admin calls (Phase 15A).
 * @template {{ admin: object }} M
 * @param {M} moderation @param {ReturnType<typeof makePath2>} path2Flow
 * @returns {M}
 */
function withImages(moderation, path2Flow) {
  return {
    ...moderation,
    admin: { ...moderation.admin, verificationImage: path2Flow.verificationImage },
  };
}
