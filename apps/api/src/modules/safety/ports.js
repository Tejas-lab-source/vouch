// @ts-check

/** @typedef {Record<string, (...args: any[]) => Promise<any>>} StoreGroup */

/**
 * @typedef {object} SafetyStores
 * @property {{
 *   insert(blockerId: string, blockedId: string, at: Date): Promise<boolean>,
 *   remove(blockerId: string, blockedId: string): Promise<boolean>,
 *   blockedBy(blockerId: string): Promise<{ blockedId: string, createdAt: Date }[]>,
 *   othersOf(userId: string): Promise<string[]>,
 *   exists(a: string, b: string): Promise<boolean>,
 *   blockersBetween(a: string, b: string): Promise<string[]>,
 * }} blocks  `othersOf` and `exists` are symmetric (either direction).
 * @property {{ activeAmong(userIds: readonly string[], now: Date): Promise<string[]>, [more: string]: (...args: any[]) => Promise<any> }} bans
 * @property {StoreGroup} restrictions  Phase 18 (ADR 0069): per-feature restrictions and their reports.
 * @property {StoreGroup} reports  Phase 10 (see adapters/pg/stores.js).
 * @property {StoreGroup} verifications  Phase 10.
 * @property {StoreGroup} rejections  Phase 10.
 * @property {StoreGroup} erasure  Phase 10.
 * @property {StoreGroup} grievances  Phase 15A (ADR 0037): the public grievance form.
 * @property {StoreGroup} cases  Phase 15A (ADRs 0033–0035): priority, disable first, warnings, flags, appeals, requests.
 * @property {StoreGroup} path2  Phase 15A (ADR 0032): reference photos, face checks, templates, links.
 */

/**
 * Redis cache of each user's blocked-in-either-direction set, `safety:blocked:{uid}`. A set is
 * authoritative only once it has been loaded from Postgres (it then holds a marker member);
 * otherwise callers fall back to SQL.
 * @typedef {object} BlockCache
 * @property {(a: string, b: string) => Promise<void>} add  Adds the pair to both sets; throws if Redis is down.
 * @property {(a: string, b: string) => Promise<void>} forget  Drops both sets (they reload).
 * @property {(userId: string) => Promise<Set<string> | null>} members  Null when not loaded or unavailable.
 * @property {(userId: string, others: readonly string[]) => Promise<void>} load
 */

/**
 * Liveness, the 1:1 face match and one-face-one-account search (Phase 15A, ADR 0032). Dev
 * adapter by default; Rekognition (Mumbai) with the owner's `vouch-face` key.
 * @typedef {object} FaceVerification
 * @property {string} name
 * @property {() => Promise<{ sessionId: string }>} createLivenessSession
 * @property {(sessionId: string) => Promise<{ status: 'CREATED' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED', confidence: number, referenceImage: Buffer | null }>} getLivenessResult
 *   `referenceImage`: the best frame of the check (kept encrypted only until the decision).
 * @property {(source: Buffer, target: Buffer) => Promise<{ similarity: number }>} compareFaces  0–100.
 * @property {(image: Buffer, threshold: number) => Promise<{ faceId: string, externalId: string, similarity: number }[]>} searchFace
 * @property {(image: Buffer, externalId: string) => Promise<{ faceId: string }>} indexFace  A face vector, not an image.
 * @property {(faceId: string) => Promise<void>} deleteFace
 * @property {(image: Buffer) => Promise<{ ageLow: number, ageHigh: number } | null>} [detectAge]  Phase 30 (ADR 0140): the estimated age range of the one face in the image, or null when there is no estimate (no face, more than one). Throws on a provider error (including an IAM denial).
 * @property {() => Promise<{ region: string, accessKeyId: string, secretAccessKey: string, sessionToken: string, expiration: string }>} clientCredentials
 *   15-minute credentials allowed only to start a liveness stream.
 */

/**
 * A moderation API (Rekognition in production, ADR 0013).
 * @typedef {object} ModerationProvider
 * @property {string} name
 * @property {(image: Uint8Array) => Promise<import('./domain/moderation.js').ModerationFindings>} inspect
 */

/**
 * @typedef {object} SafetyDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<SafetyStores>} uow
 * @property {<T>(fn: (stores: SafetyStores) => Promise<T>) => Promise<T>} read
 * @property {(tx: import('postgres').TransactionSql) => SafetyStores} storesFor  Stores on a caller's transaction.
 * @property {BlockCache} blockCache
 * @property {number} [searchRestrictCount]  SEARCH_ANOMALY_RESTRICT_COUNT (Phase 21)
 * @property {{ getUser: (id: string) => Promise<{ id: string, createdAt: Date, status?: string, verificationMethod?: string, collegeId?: string } | null>, getUsersByPublicIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string, status: string }[]>, getUsersByIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string }[]>, requireLiveSession: (ctx: any) => Promise<void> }} identity
 * @property {any} [profiles]  profiles' public API (Phase 10)
 * @property {any} [media]  media's public API (Phase 10)
 * @property {any} [pipelines]
 * @property {any} [rateLimiter]
 * @property {any} [redis]
 * @property {() => string} [newId]
 * @property {any} [settings]
 * @property {ModerationProvider} moderation
 * @property {number} [photoCheckDailyCap]  Phase 33: PHOTO_CHECK_DAILY_CAP (paid providers only).
 * @property {import('./domain/moderation.js').ModerationThresholds} thresholds
 * @property {{ now: () => Date }} clock
 * @property {import('pino').Logger} logger
 * @property {{ setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void }} [metrics]  Phase 15A alert gauges.
 * @property {FaceVerification} [face]  Phase 15A (ADR 0032).
 * @property {import('../../platform/pii-crypto.js').PiiCrypto} [pii]
 * @property {import('./application/path2.js').Path2Settings} [path2]
 * @property {import('./application/cases.js').CaseSettings} [cases]
 * @property {import('./application/grievances.js').GrievanceSettings} [grievances]  Phase 15A, ADR 0037.
 * @property {any} [path2Flow]  Set by the wiring: the Path 2 steps moderation calls into.
 * @property {{ randomToken: () => string, hash: (token: string) => Buffer }} [tokens]  Single-use link tokens (32 random bytes; SHA-256 stored).
 */

export {};
