// @ts-check
import { randomBytes } from 'node:crypto';
import { CLUB_COVER } from '@vouch/domain';
import { lockKey } from '../../../platform/locks.js';
import { makeProcessing } from '../application/process.js';
import { makeRelease } from '../application/release.js';
import { makeRetention } from '../application/retention.js';
import { createImageSlots, makeDirectUploads } from '../application/direct.js';
import { makeUploadUseCases } from '../application/uploads.js';
import { createPipelineContentCheck } from './content-check/pipeline.js';
import { createSharpProcessor } from './image/sharp.js';
import { createMediaStores } from './pg/stores.js';
import { createS3Storage } from './storage/s3.js';

/**
 * @typedef {object} MediaOverrides  Test seams.
 * @property {import('../ports.js').StorageProvider} [storage]
 * @property {import('../ports.js').StorageProvider} [privateStorage]  ADR 0146.
 * @property {import('../ports.js').ContentCheck} [contentCheck]
 */

/**
 * Builds the media module's dependencies from the platform context.
 * @param {any} ctx  Registry context; optional `overrides.media`.
 * @returns {import('../ports.js').MediaDeps}
 */
export function buildMediaDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  /** @type {MediaOverrides} */
  const overrides = ctx.overrides?.media ?? {};
  /** @param {string} name */
  const bucket = (name) =>
    createS3Storage({
      endpoint: config.R2_ENDPOINT,
      accountId: config.R2_ACCOUNT_ID,
      region: config.R2_REGION,
      accessKeyId: config.R2_ACCESS_KEY_ID,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY,
      bucket: name,
    });
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('media', createMediaStores),
    read: (fn) => db.read('media', (/** @type {any} */ tx) => fn(createMediaStores(tx))),
    storage: overrides.storage ?? bucket(config.R2_BUCKET),
    // Upload fix (ADR 0146): every verification/ object in the private bucket, when set.
    ...(overrides.privateStorage
      ? { privateStorage: overrides.privateStorage }
      : config.R2_PRIVATE_BUCKET && !overrides.storage
        ? { privateStorage: bucket(config.R2_PRIVATE_BUCKET) }
        : {}),
    imageSlots: createImageSlots(),
    images: createSharpProcessor({
      maxPixels: config.IMAGE_MAX_PIXELS,
      quality: config.IMAGE_WEBP_QUALITY,
    }),
    contentCheck: overrides.contentCheck ?? createPipelineContentCheck(ctx.pipelines),
    settings: {
      photosMax: config.PHOTOS_MAX,
      // Phase 15B (ADR 0040): open uploads per user for the club purposes.
      purposeLimits: {
        post_image: config.MEDIA_LIMIT_POST_IMAGE ?? 24,
        club_logo: config.MEDIA_LIMIT_CLUB_LOGO ?? 2,
        // Phase 26 follow-up: club covers (a replaced cover's upload is released by clubs).
        club_cover: 4,
        club_proof: config.MEDIA_LIMIT_CLUB_PROOF ?? 3,
        // Phase 23 follow-up: open uploads per user for event covers and organiser documents.
        event_cover: 6,
        event_organiser_doc: 3,
      },
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
      // Phase 26 follow-up: purposes with a smaller file cap than UPLOAD_MAX_BYTES.
      purposeMaxBytes: { club_cover: CLUB_COVER.maxBytes },
      uploadUrlTtlSeconds: config.UPLOAD_URL_TTL_SECONDS,
      cdnBaseUrl: config.CDN_BASE_URL,
      privatePhotoUrlTtlSeconds: config.PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS ?? 300,
      cdnPurge:
        config.CDN_PURGE_URL && config.CDN_PURGE_TOKEN
          ? { url: config.CDN_PURGE_URL, token: config.CDN_PURGE_TOKEN }
          : null,
    },
    clock,
    newId: ctx.newId,
    randomKey: () => randomBytes(16).toString('base64url'),
    lockKey,
    logger: logger.child({ module: 'media' }),
    metrics: ctx.metrics,
  };
}

/** @param {import('../ports.js').MediaDeps} deps */
export function buildMediaHandlers(deps) {
  return {
    ...makeUploadUseCases(deps),
    uploadContent: makeDirectUploads(deps, deps.imageSlots).uploadContent,
    processing: makeProcessing(deps),
    release: makeRelease(deps),
    purgeUploads: makeRetention(deps),
  };
}
