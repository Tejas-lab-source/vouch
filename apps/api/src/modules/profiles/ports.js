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
 * @property {'public' | 'private' | null} [visibilityMode]  Phase 20 (ADR 0080): null = not chosen.
 * @property {Date | null} [privacyChosenAt]
 * @property {string[]} [visibleFields]  Preview fields the owner shows (private mode).
 * @property {string | null} [coverPhotoId]
 * @property {Date | null} [privacyPromptSnoozedUntil]
 * @property {'my_college' | 'all_colleges'} [collegeFilter]  Phase 24 (ADR 0115): who I want to see.
 * @property {'my_college' | 'all_colleges'} [collegeVisibility]  Phase 24 (ADR 0115): who may see me.
 * @property {string | null} [discoveryClusterId]  Phase 24 (ADR 0113): null = home cluster.
 * @property {number} [discoverySettingsVersion]  Phase 24 (ADR 0114).
 * @property {Date | null} [activatedAt]  Phase 24 (ADR 0118): first activation.
 * @property {Date | null} [activationSeenAt]  Phase 24: the success screen was seen.
 * @property {boolean} [verifiedStudentsOnly]  Phase 30 (ADR 0139): "Only show verified students".
 * @property {Date | null} [faceNoticeSeenAt]  Phase 30: the one-time notice about face accounts.
 * @property {Date | null} [simpleRulesAt]  Phase 33: held to the simple rules (no bio or prompts needed).
 */

/** @typedef {'report' | 'graduation' | 'verification_request' | 'priority_report' | 'reverification' | 'account_deleted' | 'profile_upgrade' | 'no_cover' | 'face_photo'} HiddenReason */

/**
 * @typedef {object} PhotoRecord
 * @property {string} id  The upload id (owner decision, Phase 6).
 * @property {string} userId
 * @property {'pending' | 'approved' | 'rejected' | 'deleted'} status
 * @property {number} position
 * @property {string | null} key1080
 * @property {string | null} key400
 * @property {boolean} [disabled]  Phase 15A: a reported photo that is switched off.
 * @property {'public' | 'private'} [location]  Phase 20: where the bytes are now.
 * @property {'public' | 'private'} [targetLocation]  Phase 20: where they should be.
 * @property {'match' | 'no_match' | 'no_template' | null} [faceMatch]  Phase 20: the cover check (null = not checked).
 * @property {number | null} [faceCount]  Phase 33: faces the automatic check found (null = not counted).
 * @property {Date | null} [faceCheckedAt]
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
 *   insertIfMissing(p: { userId: string, collegeId: string, clusterId: string, birthDate: string, at: Date, visibilityMode?: 'public' | 'private' | null, name?: string | null }): Promise<boolean>,
 *   find(userId: string): Promise<ProfileRecord | null>,
 *   findForUpdate(userId: string): Promise<ProfileRecord | null>,
 *   update(userId: string, fields: Omit<ProfileRecord, 'userId' | 'collegeId' | 'clusterId' | 'birthDate'>, at: Date): Promise<void>,
 *   setHiddenReasons(userId: string, reasons: HiddenReason[]): Promise<void>,
 *   setOnboarding(userId: string, step: number, completedAt: Date | null, at: Date): Promise<void>,
 *   setSimpleRules?(userId: string, at: Date): Promise<void>,
 *   listSimpleCandidates?(afterUserId: string | null, limit: number): Promise<string[]>,
 *   setDiscoverySettings(userId: string, d: { discoveryClusterId: string | null, collegeFilter: 'my_college' | 'all_colleges', collegeVisibility: 'my_college' | 'all_colleges' }, at: Date): Promise<number>,
 *   markActivated(userId: string, at: Date): Promise<boolean>,
 *   markActivationSeen(userId: string, at: Date): Promise<void>,
 *   funnelCounts(): Promise<{ pending: number, active: number, hidden: number, activated: number, activationSeen: number }>,
 *   syncCollegeCluster(collegeId: string, clusterId: string, at: Date): Promise<{ userId: string, status: string, version: number }[]>,
 *   setCollege(userId: string, collegeId: string, clusterId: string, at: Date): Promise<{ status: string, version: number } | null>,
 *   setStudentSettings(userId: string, d: { verifiedStudentsOnly?: boolean, noticeSeenAt?: Date }, at: Date): Promise<number>,
 *   findActiveMany(ids: readonly string[]): Promise<ProfileRecord[]>,
 *   remove(userId: string): Promise<number>,
 *   setPrivacy(userId: string, p: { visibilityMode?: 'public' | 'private', visibleFields?: string[], coverPhotoId?: string | null, chosenAt?: Date | null, snoozedUntil?: Date | null }, at: Date): Promise<void>,
 * }} profiles
 * @property {{
 *   viewsFor(viewerId: string, ids: readonly string[], now: Date): Promise<Map<string, import('./domain/privacy.js').ProfileView>>,
 * }} access
 * @property {{
 *   listForUser(userId: string): Promise<PhotoRecord[]>,
 *   findForUpdate(id: string): Promise<PhotoRecord | null>,
 *   listForUserForUpdate(userId: string): Promise<PhotoRecord[]>,
 *   setPosition(id: string, position: number, at: Date): Promise<void>,
 *   insert(p: { id: string, userId: string, status: 'pending' | 'approved' | 'rejected', position: number, key1080: string | null, key400: string | null, at: Date }): Promise<void>,
 *   setStatus(id: string, status: PhotoRecord['status'], keys: PhotoKeys | null, at: Date): Promise<void>,
 *   setFaceCount?(id: string, count: number): Promise<void>,
 *   setDisabled(userId: string, photoIds: readonly string[], at: Date | null): Promise<number>,
 *   approvedForUsers(ids: readonly string[]): Promise<PhotoRecord[]>,
 *   setFaceMatch(id: string, match: 'match' | 'no_match' | 'no_template', at: Date): Promise<void>,
 *   setTargetLocation(userId: string, ids: readonly string[], target: 'public' | 'private', at: Date): Promise<number>,
 *   setLocation(id: string, location: 'public' | 'private', keys: PhotoKeys, at: Date): Promise<void>,
 *   pendingMoves(limit: number): Promise<PhotoRecord[]>,
 *   publicHiddenCount(): Promise<number>,
 *   modeCounts(): Promise<Record<string, number>>,
 * }} photos
 * @property {{
 *   listForUser(userId: string): Promise<SectionRecord[]>,
 *   listForUsers(ids: readonly string[]): Promise<SectionRecord[]>,
 *   upsert(s: SectionRecord & { at: Date }): Promise<void>,
 *   remove(userId: string, type: string): Promise<number>,
 * }} sections
 * @property {{ byIds(ids: readonly string[]): Promise<{ id: string, name: string, clusterId: string, shortName?: string | null }[]> }} colleges
 * @property {{ list(): Promise<{ id: string, name: string, city: string }[]>, byId(id: string): Promise<{ id: string, name: string, city: string } | null>, activeCounts(): Promise<Map<string, number>>, collegeMoves(): Promise<{ collegeId: string, clusterId: string }[]> }} clusters
 *   Phase 24: discovery clusters (counts never leave the server).
 */

/**
 * What the cache keeps per person (Phase 20, ADR 0084): both variants, so a mode change needs one
 * invalidation. Photos hold keys and locations, never signed URLs.
 * @typedef {{ mode: 'public' | 'private', full: any, preview: any | null, cover: string | null }} CardEntry
 */

/**
 * Redis cache of profile cards, `profiles:card:{userId}`, an hour.
 * @typedef {object} CardCache
 * @property {(userIds: readonly string[]) => Promise<{ found: Map<string, any>, versions: Map<string, string> }>} getMany
 *   `found` entries are `CardEntry`; `versions` is each person's cache version, read before building.
 * @property {(cards: readonly { userId: string, card: unknown, version?: string }[]) => Promise<void>} setMany
 *   `card` is a `CardEntry`; stored only if the person's version is still `version` (Phase 33).
 * @property {(userId: string) => Promise<void>} invalidate
 */

/**
 * What profiles uses from identity and media (their public APIs only).
 * @typedef {object} IdentityApi
 * @property {(id: string) => Promise<{ id: string, publicId: string, collegeId: string, status: string, birthDate: Date | string } | null>} getUser
 * @property {(ids: readonly string[]) => Promise<{ id: string, publicId: string, verificationMethod?: string, status?: string }[]>} getUsersByIds
 * @property {(id: string) => Promise<{ gradYear: number | null, status: 'ok' | 'due_soon' | 'lapsed' | 'needs_grad_year' | 'not_applicable', dueAt: string | null } | null>} [graduationOf]
 *
 * @typedef {object} MediaApi
 * @property {(keys: readonly string[]) => Promise<void>} deleteObjects
 * @property {(uploadId: string, userId: string) => Promise<{ released: boolean }>} releaseUpload
 * @property {(key: string) => string} photoUrl
 * @property {(key: string) => Promise<string>} [signedPhotoUrl]  Phase 20: short-lived GET URL of a private photo.
 * @property {(input: { from: string, to: string }) => Promise<void>} [copyPhoto]
 * @property {(keys: readonly string[]) => Promise<void>} [purgeCdn]
 * @property {(key: string) => Promise<Buffer | null>} [readPhoto]
 */

/**
 * Everything the profiles use cases receive.
 * @typedef {object} ProfilesDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ProfilesStores>} uow
 * @property {<T>(fn: (stores: ProfilesStores) => Promise<T>, options?: { snapshot?: boolean }) => Promise<T>} read
 * @property {CardCache} cards
 * @property {{ isEnabledOr: (key: string, subject: unknown, fallback: boolean) => Promise<boolean>, isSwitchedOn?: (key: string) => Promise<boolean> }} [flags]  Phase 20; `isSwitchedOn` Phase 33.
 * @property {boolean} [privacyDefault]  `PROFILE_PRIVACY_ENABLED`: the flag's default.
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} [rateLimiter]  Phase 24.
 * @property {{ minActive?: number, switchPerDay?: number, clustersDefault?: boolean }} [discoverySettings]  Phase 24 (ADR 0113).
 * @property {IdentityApi} identity
 * @property {MediaApi} media
 * @property {Map<string, Readonly<import('@vouch/contracts').SectionDefinition>>} sections
 * @property {{ run: (name: string, input: unknown) => Promise<unknown> }} pipelines
 * @property {{ now: () => Date }} clock
 * @property {number} photosMax
 * @property {{ count: (name: string, help: string, labels: Record<string, string>, amount?: number) => void, setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void }} [metrics]
 * @property {(key: string, target: 'public' | 'private') => string} [movedKey]  Phase 20: the new key of a moved variant.
 * @property {(userId: string) => void} [enqueueReconcile]  Phase 20: queue `profiles.photoVisibility` (best effort).
 * @property {{ recheckSeconds?: number, snoozeDays?: number, moveBatch?: number }} [privacySettings]
 */

export {};
