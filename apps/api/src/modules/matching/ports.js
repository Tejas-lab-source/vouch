// @ts-check

/**
 * @typedef {object} MatchRecord
 * @property {string} id
 * @property {string} userLow
 * @property {string} userHigh
 * @property {Date} createdAt
 * @property {Date | null} unmatchedAt
 * @property {Date | null} anonymisedAt
 */

/**
 * @typedef {object} MatchingStores
 * @property {{
 *   insertLike(swiperId: string, targetId: string, at: Date, source?: 'deck' | 'radar' | 'search'): Promise<boolean>,
 *   pairState(me: string, targetId: string, userLow: string, userHigh: string): Promise<{ reverseLike: boolean, previouslyUnmatched: boolean }>,
 *   insertPasses(passes: readonly { swiperId: string, targetId: string, swipedAt: string }[]): Promise<{ swiperId: string, targetId: string, createdAt: Date }[]>,
 *   likesInCount(userId: string): Promise<number>,
 *   pendingLikesBatch(afterId: string | null, limit: number): Promise<{ userId: string, likes: number }[]>,
 *   forUser(userId: string): Promise<{ targetId: string, direction: number, createdAt: Date, likedItem?: string | null }[]>,
 *   removeForUser(userId: string): Promise<number>,
 *   purgePasses(partition: number, olderThan: Date, limit: number, radarOlderThan?: Date | null): Promise<number>,
 *   insertRadarPass(swiperId: string, targetId: string, at: Date): Promise<boolean>,
 *   radarLikesIn(userId: string, before: { at: Date, id: string } | null, limit: number): Promise<{ swiperId: string, createdAt: Date }[]>,
 *   hasPendingRadarLike(likerId: string, userId: string): Promise<boolean>,
 *   setLikedItem(swiperId: string, targetId: string, item: string): Promise<void>,
 *   likedItemsOf(others: readonly string[], me: string): Promise<{ swiperId: string, likedItem: string }[]>,
 *   deletePass(swiperId: string, targetId: string, notBefore: Date): Promise<number>,
 * }} swipes
 * @property {{
 *   createOrGet(match: { id: string, userLow: string, userHigh: string, at: Date }): Promise<{ match: MatchRecord, created: boolean }>,
 *   findPair(userLow: string, userHigh: string): Promise<MatchRecord | null>,
 *   find(id: string): Promise<MatchRecord | null>,
 *   findForUpdate(id: string): Promise<MatchRecord | null>,
 *   setUnmatched(id: string, at: Date): Promise<void>,
 *   activeForUser(userId: string, after: { createdAt: Date, id: string } | null, limit: number): Promise<MatchRecord[]>,
 *   allForUser(userId: string): Promise<MatchRecord[]>,
 *   anonymise(id: string, userLow: string, userHigh: string, at: Date): Promise<void>,
 * }} matches
 * @property {FreeStores} free  Phase 34: Free now hours and waves.
 */

/**
 * Phase 34 (Free now). Rows are camel-cased by the driver.
 * @typedef {{ userId: string, sessionId: string, campusId: string, activity: string, audience: string, startedAt: Date, endsAt: Date }} FreeSession
 * @typedef {{ id: string, senderId: string, targetId: string, senderSessionId: string, activity: string, expiresAt: Date, dismissedSessionId?: string | null, matchId: string | null }} FreeWave
 * @typedef {{
 *   session(userId: string, now: Date): Promise<FreeSession | null>,
 *   start(row: { userId: string, sessionId: string, campusId: string, activity: string, audience: string, startedAt: Date, endsAt: Date }): Promise<FreeSession | null>,
 *   end(userId: string, at: Date): Promise<void>,
 *   freeOn(campusId: string, viewerId: string, now: Date, limit: number): Promise<{ userId: string, sessionId: string, activity: string, audience: string, endsAt: Date }[]>,
 *   sessionsOf(ids: readonly string[], now: Date): Promise<FreeSession[]>,
 *   matchedAmong(userId: string, ids: readonly string[]): Promise<Map<string, string>>,
 *   insertWave(w: { id: string, senderId: string, targetId: string, sessionId: string, activity: string, at: Date, expiresAt: Date }): Promise<boolean>,
 *   wavedIn(sessionId: string): Promise<Set<string>>,
 *   wavesTo(targetId: string, targetSessionId: string | null, now: Date): Promise<FreeWave[]>,
 *   liveWave(senderId: string, targetId: string, now: Date): Promise<FreeWave | null>,
 *   findWave(id: string): Promise<FreeWave | null>,
 *   dismiss(id: string, targetId: string, targetSessionId: string): Promise<void>,
 *   setMatched(a: string, b: string, matchId: string): Promise<void>,
 *   activityOfMatch(matchId: string, userId: string): Promise<string | null>,
 *   removeBetween(a: string, b: string): Promise<void>,
 *   removeForUser(userId: string): Promise<void>,
 *   purge(before: Date): Promise<number>,
 * }} FreeStores
 */

/**
 * Passes waiting to be written (Redis). The pending set per swiper lets the deck builder
 * exclude them before they reach Postgres.
 * @typedef {object} PassBuffer
 * @property {(pass: { swiperId: string, targetId: string, swipedAt: string }) => Promise<number>} push  Returns the buffer length.
 * @property {(count: number) => Promise<{ swiperId: string, targetId: string, swipedAt: string }[]>} take
 * @property {(swiperId: string) => Promise<Set<string>>} pendingFor
 * @property {(passes: readonly { swiperId: string, targetId: string }[]) => Promise<void>} settle  Clears pending entries once written.
 * @property {(userId: string) => Promise<void>} forget
 * @property {(swiperId: string, targetId: string, notBefore: string) => Promise<'buffer' | 'written' | 'none'>} [undoLast]  Phase 33: takes back the swiper's last pass if it is this target and not older than `notBefore`. `buffer`: removed before it was written; `written`: already flushed (the caller deletes the row).
 * @property {(batch: readonly { swiperId: string, targetId: string }[]) => Promise<Set<string>>} [undoneAmong]  Phase 33: `swiper:target` keys of passes taken back while on their way to Postgres.
 */

/**
 * @typedef {object} MatchingDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<MatchingStores>} uow
 * @property {<T>(fn: (stores: MatchingStores) => Promise<T>) => Promise<T>} read
 * @property {PassBuffer} passes
 * @property {{ enqueueWrite: (passes: readonly { swiperId: string, targetId: string, swipedAt: string }[]) => Promise<void>, enqueueFlush: () => Promise<void> }} queue
 * @property {(tx: import('postgres').TransactionSql, a: string, b: string) => Promise<void>} lockPair
 * @property {{ getUsersByPublicIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string, status: string }[]>, getUsersByIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string }[]>, getUser?: (id: string) => Promise<any>, getUserCampusContext?: (userId: string) => Promise<any> }} identity
 * @property {{ isActive: (userId: string) => Promise<boolean>, getCardsFor: (viewerId: string, ids: readonly string[]) => Promise<any[]>, photoIdsAt?: (userId: string, indexes: readonly number[]) => Promise<string[]> }} profiles
 * @property {{ isEnabledOr: (key: string, subject: { userId?: string }, fallback: boolean) => Promise<boolean> }} [flags]  Phase 33 (Stage 5).
 * @property {{ wasServed: (viewerId: string, targetId: string) => Promise<boolean>, eligibleAmong?: (viewerId: string, ids: readonly string[], options?: { seenExempt?: ReadonlySet<string> }) => Promise<Map<string, string>>, gendersOf?: (ids: readonly string[]) => Promise<Map<string, number>> }} discovery
 * @property {{ blockPolicy: { isBlocked: (a: string, b: string, options?: { tx?: import('postgres').TransactionSql }) => Promise<boolean> }, restrictions?: { restrictedAmong: (ids: readonly string[], feature: 'radar') => Promise<string[]> } }} safety  Phase 34: `restrictions` (Free now honours the Radar restriction).
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {(ms: number) => void} observeLockHold  Pair-lock hold time per like.
 * @property {any} [rateLimiter]  Phase 34: Free now limits.
 * @property {{ emitToUser: (userId: string, event: string, payload: unknown) => void }} [sockets]  Phase 34: `free_now.changed`.
 * @property {import('./adapters/redis/free-shown.js').FreeShown} [freeShown]  Phase 34: who the latest list showed.
 */

export {};
