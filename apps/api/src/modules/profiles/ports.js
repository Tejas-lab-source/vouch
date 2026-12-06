// @ts-check

/**
 * @typedef {object} ProfileRecord
 * @property {string} userId  Internal user id (never returned to clients).
 * @property {string} collegeId
 * @property {string} clusterId
 * @property {string | null} name
 * @property {number | null} gender
 * @property {number[]} interestedIn
 * @property {string | null} bio
 * @property {string} birthDate  `YYYY-MM-DD`
 * @property {number} minAge
 * @property {number} maxAge
 * @property {import('./domain/profile.js').ProfileStatus} status
 * @property {boolean} [onlyMyCollege]  Phase 15A (ADR 0029).
 * @property {HiddenReason[]} [hiddenReasons]  Why a hidden profile is hidden (Phase 15A).
 * @property {string | null} [lookingFor]  Phase 16 (ADR 0049): Profile v2 fields.
 * @property {string | null} [relationshipStyle]
 * @property {string | null} [relationshipStyleVisibility]
 * @property {number[]} [interests]
 * @property {string | null} [drinking]
 * @property {string | null} [smoking]
 * @property {string | null} [workout]
 * @property {string | null} [diet]
 * @property {number[]} [languages]
 * @property {string | null} [homeState]
 * @property {number | null} [heightCm]
 * @property {number | null} [course]
 * @property {string[]} [dealbreakers]
 * @property {number} [onboardingStep]  Phase 16 (ADR 0053).
 * @property {Date | null} [onboardingCompletedAt]
 */

/** @typedef {'report' | 'graduation' | 'verification_request' | 'priority_report' | 'reverification' | 'account_deleted' | 'profile_upgrade'} HiddenReason */

/**
 * @typedef {object} PhotoRecord
 * @property {string} id  The upload id (owner decision, Phase 6).
 * @property {string} userId
 * @property {'pending' | 'approved' | 'rejected' | 'deleted'} status
 * @property {number} position
 * @property {string | null} key1080
 * @property {string | null} key400
 */

/**
 * @typedef {object} SectionRecord
 * @property {string} userId
 * @property {string} type
 * @property {number} schemaVersion
 * @property {unknown} data
 * @property {number} position
 */

/** @typedef {{ w1080: string, w400: string }} PhotoKeys */

/**
 * @typedef {object} ProfilesStores
 * @property {{
 *   insertIfMissing(p: { userId: string, collegeId: string, clusterId: string, birthDate: string, at: Date }): Promise<boolean>,
 *   find(userId: string): Promise<ProfileRecord | null>,
 *   findForUpdate(userId: string): Promise<ProfileRecord | null>,
 *   update(userId: string, fields: Omit<ProfileRecord, 'userId' | 'collegeId' | 'clusterId' | 'birthDate'>, at: Date): Promise<void>,
 *   setHiddenReasons(userId: string, reasons: HiddenReason[]): Promise<void>,
 *   setOnboarding(userId: string, step: number, completedAt: Date | null, at: Date): Promise<void>,
 *   findActiveMany(ids: readonly string[]): Promise<ProfileRecord[]>,
 *   remove(userId: string): Promise<number>,
 * }} profiles
 * @property {{
 *   listForUser(userId: string): Promise<PhotoRecord[]>,
 *   findForUpdate(id: string): Promise<PhotoRecord | null>,
 *   listForUserForUpdate(userId: string): Promise<PhotoRecord[]>,
 *   setPosition(id: string, position: number, at: Date): Promise<void>,
 *   insert(p: { id: string, userId: string, status: 'pending' | 'approved' | 'rejected', position: number, key1080: string | null, key400: string | null, at: Date }): Promise<void>,
 *   setStatus(id: string, status: PhotoRecord['status'], keys: PhotoKeys | null, at: Date): Promise<void>,
 *   setDisabled(userId: string, photoIds: readonly string[], at: Date | null): Promise<number>,
 *   approvedForUsers(ids: readonly string[]): Promise<PhotoRecord[]>,
 * }} photos
 * @property {{
 *   listForUser(userId: string): Promise<SectionRecord[]>,
 *   listForUsers(ids: readonly string[]): Promise<SectionRecord[]>,
 *   upsert(s: SectionRecord & { at: Date }): Promise<void>,
 *   remove(userId: string, type: string): Promise<number>,
 * }} sections
 * @property {{ byIds(ids: readonly string[]): Promise<{ id: string, name: string, clusterId: string, shortName?: string | null }[]> }} colleges
 */

/**
 * Redis cache of profile cards, `profiles:card:{userId}`, an hour.
 * @typedef {object} CardCache
 * @property {(userIds: readonly string[]) => Promise<Map<string, unknown>>} getMany
 * @property {(cards: readonly { userId: string, card: unknown }[]) => Promise<void>} setMany
 * @property {(userId: string) => Promise<void>} invalidate
 */

/**
 * What profiles uses from identity and media (their public APIs only).
 * @typedef {object} IdentityApi
 * @property {(id: string) => Promise<{ id: string, publicId: string, collegeId: string, status: string, birthDate: Date | string } | null>} getUser
 * @property {(ids: readonly string[]) => Promise<{ id: string, publicId: string, verificationMethod?: string }[]>} getUsersByIds
 * @property {(id: string) => Promise<{ gradYear: number | null, status: 'ok' | 'due_soon' | 'lapsed' | 'needs_grad_year' | 'not_applicable', dueAt: string | null } | null>} [graduationOf]
 *
 * @typedef {object} MediaApi
 * @property {(keys: readonly string[]) => Promise<void>} deleteObjects
 * @property {(uploadId: string, userId: string) => Promise<{ released: boolean }>} releaseUpload
 * @property {(key: string) => string} photoUrl
 */

/**
 * Everything the profiles use cases receive.
 * @typedef {object} ProfilesDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ProfilesStores>} uow
 * @property {<T>(fn: (stores: ProfilesStores) => Promise<T>, options?: { snapshot?: boolean }) => Promise<T>} read
 * @property {CardCache} cards
 * @property {IdentityApi} identity
 * @property {MediaApi} media
 * @property {Map<string, Readonly<import('@vouch/contracts').SectionDefinition>>} sections
 * @property {{ run: (name: string, input: unknown) => Promise<unknown> }} pipelines
 * @property {{ now: () => Date }} clock
 * @property {number} photosMax
 */

export {};
