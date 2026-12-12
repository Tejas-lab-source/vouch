// @ts-check

/**
 * @typedef {import('zod').output<typeof import('@vouch/contracts').Candidate>} CandidateShape
 * @typedef {CandidateShape & { collegeId: string }} Candidate
 * @typedef {Candidate & { clusterId: string, effectiveClusterId?: string, visiting?: boolean, settingsVersion?: number }} Viewer
 *   Phase 24: `clusterId` is the home cluster; `effectiveClusterId` the cluster the viewer
 *   discovers in (their discovery cluster when `discovery.clusters.v1` is on, else home);
 *   `visiting` whether visitors count; `settingsVersion` the discovery settings version.
 */

/**
 * Reads candidates from the published views (`profiles.candidates_v`, `matching.seen_v`,
 * `safety.block_pairs_v`, `identity.active_users_v`), on the read replica when configured.
 * @typedef {object} CandidateSource
 * @property {(userId: string, today: Date) => Promise<Viewer | null>} viewer  Null unless active.
 * @property {(viewer: Viewer, today: Date, limit: number) => Promise<Candidate[]>} candidates
 *   Eligible people in the viewer's cluster only, most recently active first.
 * @property {(clusterId: string, today: Date, limit: number, visiting?: boolean) => Promise<Candidate[]>} clusterPool
 *   Phase 17: the cluster's most recently active eligible people, for the cold deck.
 * @property {(ids: readonly string[]) => Promise<Map<string, number>>} pendingLikes
 *   Phase 17: unanswered incoming likes per person (counts only; people with none are absent).
 * @property {(ids: readonly string[]) => Promise<Map<string, import('./domain/taste.js').Featured>>} featuresOf
 *   Phase 17, Stage 2: the learning features of each active person in `ids`.
 * @property {(viewer: Viewer, ids: readonly string[], exempt: ReadonlySet<string>, now: Date) => Promise<(Candidate & { publicId: string })[]>} eligibleAmong
 *   Phase 18 (Radar): the read check for `ids` with the data the preference filters need; `exempt` ids skip only the "already swiped" rule.
 * @property {(viewerId: string, ids: readonly string[]) => Promise<Set<string>>} swipedAmong
 * @property {(viewerId: string, ids: readonly string[], now: Date) => Promise<{ viewerActive: boolean, version?: number | null, clusterId?: string | null, visitors?: Set<string>, allowed: Map<string, string> }>} readCheck
 *   Phase 17 follow-up (ADR 0063): the read-time safety check for a page, in one statement. `allowed`
 *   maps each id that may still be shown to its public id; everything else is dropped.
 * @property {(viewer: Viewer, ids: readonly string[]) => Promise<Set<string>>} [otherCollegeOnlyAmong]
 *   Phase 15A: ids hidden from the viewer by "only my college".
 */

/**
 * Decks, served sets and exposure counters in Redis.
 * @typedef {object} DeckStore
 * @property {(userId: string, ids: readonly string[], extras?: { slots?: number[], why?: string[], version?: number }) => Promise<boolean>} write  Replaces the deck, keeps served. `extras` (Phase 17) are parallel to `ids`: the slot kind (0 ranked, 1 exploration) and the compact reasons. Phase 24: with `version`, written only if no newer settings version was announced (false = stale, nothing written).
 * @property {(userId: string, count: number) => Promise<{ ids: string[], version: number } | null>} popWithVersion  Phase 24: pop with the settings version the deck was built for.
 * @property {(userId: string, version: number) => Promise<void>} invalidate  Phase 24: a settings change to `version`: drop the deck and refuse older builds.
 * @property {(userId: string, ids: readonly string[]) => Promise<{ buildId: string, positions: number[], slots: number[], why: Array<Array<Record<string, any>>> } | null>} positions
 *   The build the deck came from and each card's position in it; null when unknown (expired).
 * @property {(userId: string, count: number) => Promise<string[] | null>} pop  Null when no deck exists.
 * @property {(userId: string) => Promise<number>} remaining
 * @property {(userId: string, ids: readonly string[]) => Promise<void>} markServed
 * @property {(userId: string, targetId: string) => Promise<boolean>} wasServed
 * @property {(userId: string, otherId: string) => Promise<void>} remove
 * @property {(userId: string) => Promise<void>} drop
 * @property {(ids: readonly string[], day: string) => Promise<Map<string, number>>} exposure
 * @property {(ids: readonly string[], day: string) => Promise<void>} countExposure
 */

/**
 * Taste counters and summaries in Redis (Phase 17, Stage 2, ADR 0060).
 * @typedef {object} TasteStore
 * @property {(uid: string, kind: 's' | 'l' | 'p', pairs: ReadonlyArray<readonly [string, number]>) => Promise<'ok' | 'off' | 'missing'>} update
 *   One command: shown (`s`), like (`l`) or pass (`p`). `off` when the student turned learning
 *   off; `missing` when Redis has no counters (restore them from Postgres, then retry).
 * @property {(uid: string, rows: ReadonlyArray<{ feature: string, shown: number, liked: number }>) => Promise<void>} restore
 * @property {(count: number) => Promise<string[]>} takeDirty  Students changed since the last snapshot.
 * @property {(uids: readonly string[]) => Promise<void>} markDirty
 * @property {(uid: string) => Promise<Map<string, { shown: number, liked: number }> | null>} counters
 * @property {(uid: string, summary: import('./domain/taste.js').Summary) => Promise<void>} putSummary
 * @property {(uids: readonly string[]) => Promise<Map<string, import('./domain/taste.js').Summary | null>>} summaries
 * @property {(uids: readonly string[]) => Promise<Set<string>>} offAmong
 * @property {(uid: string, off: boolean) => Promise<void>} setOff
 * @property {(uids: readonly string[]) => Promise<void>} replaceOff
 * @property {(uid: string) => Promise<void>} clear
 * @property {() => Promise<{ used: number, max: number, ratio: number | null }>} memory
 */

/**
 * @typedef {object} Ranker
 * @property {(scored: readonly import('./domain/ranking.js').Scored[], options?: { v1?: boolean, seed?: number, overrides?: Record<string, number> }) => import('./domain/ranking.js').Ranked[]} rank
 *   `v1: false` is the `recs.ranking.v1` kill switch (the pre-Phase-17 ranking); `seed` fixes the
 *   exploration slots of one build.
 */

/**
 * @typedef {object} RankingSettings
 * @property {number} weightBase
 * @property {number} weightRecency
 * @property {number} weightCompleteness
 * @property {number} weightNewUser
 * @property {number} recencyHalfLifeHours
 * @property {number} newUserDays
 * @property {number} exposureCap
 * @property {number} maxNewUsersTop10
 * @property {number} maxPhotos
 * @property {number} [weightIntent]
 * @property {number} [weightInterests]
 * @property {number} [weightLifestyle]
 * @property {number} [weightLanguage]
 * @property {number} [weightStyle]
 * @property {number} [explorationRate]
 * @property {number} [congestionPending]
 * @property {number} [weightRelevance]
 * @property {number} [weightCf]
 * @property {number} [minSwipes]
 */

/**
 * @typedef {object} DiscoveryDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ReturnType<typeof import('./adapters/pg/stores.js').createDiscoveryStores>>} uow  Outbox writes and the interaction log.
 * @property {CandidateSource} source
 * @property {DeckStore} decks
 * @property {Ranker} ranker
 * @property {RankingSettings} settings
 * @property {import('../../platform/pipelines.js').Pipelines} pipelines
 * @property {{ blockPolicy: { blockedAmong: (viewerId: string, ids: readonly string[]) => Promise<Set<string>> }, bannedAmong: (ids: readonly string[]) => Promise<Set<string>> }} safety
 * @property {{ getCardsFor: (viewerId: string, ids: readonly string[]) => Promise<any[]> }} profiles
 * @property {{ getUsersByPublicIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string }[]>, getUsersByIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string }[]> }} identity
 * @property {{ enqueueBuild: (userId: string, reason: keyof typeof import('./domain/deck.js').BUILD_PRIORITY) => Promise<void> }} builds
 * @property {{ now: () => Date }} clock
 * @property {import('pino').Logger} logger
 * @property {{ count: (name: string, help: string, labels: Record<string, string>, amount?: number) => void }} [metrics]
 */

/**
 * What interaction tracking adds (Phase 16, ADRs 0054–0056).
 * @typedef {object} TrackingDeps
 * @property {{ isEnabledOr: (key: string, subject: object, fallback: boolean) => Promise<boolean> }} flags
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} rateLimiter
 * @property {{ count: (name: string, help: string, labels: Record<string, string>, amount?: number) => void, setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void }} metrics
 * @property {{ enabledByDefault: boolean, retentionDays: number, impressionRetentionDays: number, partitionsAhead: number, batchMax: number, perMinute: number }} tracking
 * @property {<T>(fn: (stores: ReturnType<typeof import('./adapters/pg/stores.js').createDiscoveryStores>) => Promise<T>) => Promise<T>} read
 * @property {{ firstTime: (key: string, ttlSeconds: number) => Promise<boolean> }} marks
 */

export {};
