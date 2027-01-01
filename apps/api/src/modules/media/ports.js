// @ts-check

/**
 * @typedef {import('./domain/upload.js').UploadStatus} UploadStatus
 *
 * @typedef {object} UploadRecord
 * @property {string} id  Also the photo id once processed (owner decision, Phase 6).
 * @property {string} userId
 * @property {string} rawKey
 * @property {'image/jpeg' | 'image/png' | 'image/webp'} contentType
 * @property {number} maxBytes  The exact size fixed in the presigned URL.
 * @property {UploadStatus} status
 * @property {string | null} photoKey  Random key for the photo's public variants.
 * @property {string | null} errorCode
 * @property {Date} createdAt
 * @property {import('./domain/upload.js').UploadPurpose} [purpose]  Phase 15B (ADR 0040).
 * @property {number | null} [faceCount]  Phase 33: faces the automatic check found (profile photos).
 */

/**
 * @typedef {object} UploadStore
 * @property {(upload: { id: string, userId: string, rawKey: string, contentType: string, maxBytes: number, createdAt: Date, purpose?: import('./domain/upload.js').UploadPurpose }) => Promise<void>} insert
 * @property {(id: string, userId: string) => Promise<UploadRecord | null>} findForUser
 * @property {(id: string) => Promise<UploadRecord | null>} [find]  Phase 15B: no lock (reads).
 * @property {(id: string) => Promise<UploadRecord | null>} findForUpdate  Locks the row.
 * @property {(userId: string) => Promise<UploadRecord[]>} listForUser
 * @property {(id: string, at: Date) => Promise<void>} markUploaded
 * @property {(id: string, photoKey: string) => Promise<string>} startProcessing
 *   Sets `processing` and keeps an existing photo key (retries reuse it); returns the key.
 * @property {(id: string, count: number) => Promise<void>} [setFaceCount]  Phase 33.
 * @property {(id: string) => Promise<void>} markInReview  Also stamps `processed_at` (the time it was flagged).
 * @property {(afterId: string | null, limit: number) => Promise<{ id: string, userId: string, flaggedAt: Date }[]>} listInReview  Oldest first.
 * @property {(flaggedBefore: Date) => Promise<number>} countInReviewBefore
 * @property {(id: string, at: Date) => Promise<void>} markApproved
 * @property {(id: string, reason: string, at: Date) => Promise<void>} markRejected
 * @property {(id: string) => Promise<void>} remove
 * @property {(userId: string) => Promise<number>} removeForUser
 * @property {(olderThan: Date, limit: number) => Promise<{ id: string, photoKey: string | null }[]>} purgeFinished
 *   Deletes up to `limit` rejected, expired or never-confirmed rows created before `olderThan`.
 */

/** @typedef {{ uploads: UploadStore }} MediaStores */

/**
 * Object storage (Cloudflare R2; SeaweedFS locally). Implemented by `adapters/storage/s3.js`.
 * @typedef {object} StorageProvider
 * @property {(input: { key: string, contentType: string, contentLength: number, expiresInSeconds: number }) => Promise<string>} presignPut
 *   A URL that accepts exactly one PUT with this content type and length.
 * @property {(input: { key: string, expiresInSeconds: number }) => Promise<string>} presignGet  Short-lived read URL for a private object (Phase 10).
 * @property {(key: string) => Promise<{ contentLength: number, contentType: string | null } | null>} head
 * @property {(key: string, maxBytes: number) => Promise<Buffer>} read
 * @property {(key: string, body: Buffer, options: { contentType: string, cacheControl?: string }) => Promise<void>} write
 * @property {(keys: readonly string[]) => Promise<void>} remove  Missing keys are ignored.
 * @property {() => Promise<void>} ensureBucket  Development and tests only.
 */

/**
 * @typedef {object} ProcessedImage
 * @property {Map<import('./domain/upload.js').VariantName, { data: Buffer, width: number, height: number }>} variants
 * @property {{ width: number, height: number, format: string }} source
 */

/**
 * Decodes, auto-rotates, strips metadata and resizes. Implemented with sharp.
 * @typedef {object} ImageProcessor
 * @property {(input: Buffer) => Promise<ProcessedImage>} process
 *   Throws `ImageRejected` (`not_an_image` or `too_large`) for input it refuses.
 * @property {(input: Buffer, options: { maxEdge: number }) => Promise<{ data: Buffer, width: number, height: number }>} [normalize]
 *   Upload fix (ADR 0146): a JPEG of at most `maxEdge` px on the long edge, rotated upright and
 *   with no metadata. Throws `ImageRejected` like `process`.
 * @property {(input: Buffer) => Promise<{ width: number, height: number, color: string } | null>} [describe]
 *   Size and dominant colour (`#rrggbb`) of an encoded variant, for feed placeholders
 *   (Phase 25, ADR 0127). Optional; null when it cannot tell.
 */

/**
 * Moderation for one processed photo. Phase 7 replaces the development adapter with the
 * `safety.contentChecks` pipeline.
 * @typedef {object} ContentCheck
 * @property {(input: { userId: string, kind: 'photo', objectKey: string, contentType: 'image/webp', image: Uint8Array }) => Promise<{ verdict: 'approve' | 'reject' | 'review', reasons: string[], provider: string, faces?: number | null }>} check
 */

/**
 * @typedef {object} MediaSettings
 * @property {number} photosMax
 * @property {Partial<Record<'post_image' | 'club_logo' | 'club_cover' | 'club_proof' | 'event_cover' | 'event_organiser_doc', number>>} [purposeLimits]  Phase 15B; event purposes since the Phase 23 follow-up, `club_cover` since the Phase 26 follow-up.
 * @property {Partial<Record<'club_cover', number>>} [purposeMaxBytes]  Phase 26 follow-up: a smaller file cap than `uploadMaxBytes` for these purposes.
 * @property {number} uploadMaxBytes
 * @property {number} uploadUrlTtlSeconds
 * @property {string} cdnBaseUrl
 * @property {number} [privatePhotoUrlTtlSeconds]  Phase 20: signed URL lifetime of hidden photos.
 * @property {{ url: string, token: string } | null} [cdnPurge]  Phase 20: Cloudflare purge endpoint.
 */

/**
 * Everything the media use cases receive.
 * @typedef {object} MediaDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<MediaStores>} uow
 * @property {<T>(fn: (stores: MediaStores) => Promise<T>) => Promise<T>} read
 * @property {StorageProvider} storage
 * @property {StorageProvider} [privateStorage]  Upload fix (ADR 0146): R2_PRIVATE_BUCKET, for every
 *   `verification/` object. Without it, `storage`.
 * @property {ImageProcessor} images
 * @property {<T>(fn: () => Promise<T>) => Promise<T>} [imageSlots]  ADR 0146: images decoded at once.
 * @property {ContentCheck} contentCheck
 * @property {MediaSettings} settings
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {() => string} randomKey  16 random bytes, base64url.
 * @property {(tx: import('postgres').TransactionSql, key: string) => Promise<void>} lockKey
 * @property {import('pino').Logger} logger
 * @property {{ setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void }} [metrics]
 */

export {};
