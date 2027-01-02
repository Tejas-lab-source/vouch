// @ts-check

/**
 * @typedef {object} ConversationRecord
 * @property {string} id  Equal to the match id (owner decision, Phase 9).
 * @property {string} matchId
 * @property {string} userLow
 * @property {string} userHigh
 * @property {number} lastSeq
 * @property {Date} createdAt
 * @property {Date | null} closedAt
 */

/**
 * @typedef {object} MessageRecord
 * @property {string} conversationId
 * @property {number} seq
 * @property {string} senderId  Internal id.
 * @property {string} clientMsgId
 * @property {string} kind
 * @property {string} body
 * @property {Date} createdAt
 */

/**
 * @typedef {object} ChatStores
 * @property {{
 *   insertIfMissing(c: { id: string, userLow: string, userHigh: string, at: Date }): Promise<boolean>,
 *   find(id: string): Promise<ConversationRecord | null>,
 *   findForUpdate(id: string): Promise<ConversationRecord | null>,
 *   nextSeq(id: string): Promise<number>,
 *   recordSend(id: string, senderIsLow: boolean): Promise<{ seq: number, milestones: ('both_replied' | 'ten_messages')[] }>,
 *   close(id: string, at: Date): Promise<boolean>,
 *   forUser(userId: string, after: { activityAt: Date, id: string } | null, limit: number): Promise<(ConversationRecord & { activityAt: Date })[]>,
 *   openForUser(userId: string): Promise<ConversationRecord[]>,
 *   allForUser(userId: string): Promise<ConversationRecord[]>,
 *   replaceMembers(id: string, userLow: string, userHigh: string): Promise<void>,
 * }} conversations
 * @property {{
 *   insert(m: MessageRecord): Promise<void>,
 *   byClientId(conversationId: string, clientMsgId: string): Promise<MessageRecord | null>,
 *   last(conversationId: string, seq: number): Promise<MessageRecord | null>,
 *   after(conversationId: string, afterSeq: number, limit: number, options?: { includeDisabled?: boolean }): Promise<MessageRecord[]>,
 *   before(conversationId: string, beforeSeq: number, limit: number, options?: { includeDisabled?: boolean }): Promise<MessageRecord[]>,
 *   setDisabled(conversationId: string, seqs: readonly number[], at: Date | null): Promise<number>,
 *   countBySender(conversationId: string, senderId: string, upTo: number): Promise<number>,
 *   sentBy(userId: string): Promise<MessageRecord[]>,
 *   removeBySender(userId: string): Promise<number>,
 *   purgeClosed(olderThan: Date, limit: number): Promise<number>,
 *   purgeOlderThan(olderThan: Date, limit: number): Promise<number>,
 * }} messages
 * @property {{
 *   ensure(conversationId: string, userIds: readonly string[]): Promise<void>,
 *   advanceRead(conversationId: string, userId: string, seq: number): Promise<void>,
 *   advanceDelivered(conversationId: string, userId: string, seq: number): Promise<void>,
 *   lastRead(conversationId: string, userId: string): Promise<number>,
 *   get(conversationId: string, userId: string): Promise<{ readSeq: number, deliveredSeq: number }>,
 *   removeForUser(userId: string): Promise<number>,
 * }} cursors
 * @property {ReturnType<typeof import('./adapters/pg/game-stores.js').createGameStores>['games']} games
 * @property {ReturnType<typeof import('./adapters/pg/game-stores.js').createGameStores>['gameSettings']} gameSettings
 * @property {ReturnType<typeof import('./adapters/pg/game-stores.js').createGameStores>['gamePrompts']} gamePrompts
 * @property {ReturnType<typeof import('./adapters/pg/game-stores.js').createGameStores>['gameNudges']} gameNudges
 * @property {ReturnType<typeof import('./adapters/pg/meet-stores.js').createMeetStores>['meetPlaces']} meetPlaces  Phase 34.
 * @property {ReturnType<typeof import('./adapters/pg/meet-stores.js').createMeetStores>['meetPlans']} meetPlans  Phase 34.
 * @property {ReturnType<typeof import('./adapters/pg/meet-stores.js').createMeetStores>['meetStatuses']} meetStatuses  Phase 34.
 * @property {{
 *   sharing(userIds: readonly string[]): Promise<Set<string>>,
 *   put(userId: string, shareReadReceipts: boolean, at: Date): Promise<void>,
 *   remove(userId: string): Promise<number>,
 * }} settings  Chat privacy settings (Phase 14); a missing row means the defaults (off).
 */

/**
 * Presence in Redis (`chat:presence:{uid}`, 60 s TTL). Only "active recently" leaves chat.
 * @typedef {object} Presence
 * @property {(userId: string) => Promise<void>} touch
 * @property {(userId: string) => Promise<void>} clear
 * @property {(userId: string) => Promise<boolean>} isOnline
 */

/**
 * @typedef {object} ChatDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<ChatStores>} uow
 * @property {<T>(fn: (stores: ChatStores) => Promise<T>) => Promise<T>} read
 * @property {Presence} presence
 * @property {import('../../platform/ws.js').SocketEmitter} sockets
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} rateLimiter
 * @property {{ run: (name: string, input: unknown) => Promise<unknown>, collect: (name: string, input: unknown) => Promise<{ id: string, value: any }[]> }} pipelines
 * @property {{ getUsersByIds: (ids: readonly string[]) => Promise<{ id: string, publicId: string, status: string }[]> }} identity
 * @property {{ getCardsFor: (viewerId: string, ids: readonly string[]) => Promise<any[]> }} profiles
 * @property {{ blockPolicy: { isBlocked: (a: string, b: string) => Promise<boolean> }, bannedAmong: (ids: readonly string[]) => Promise<Set<string>>, blockersBetween: (a: string, b: string) => Promise<string[]> }} safety
 * @property {{ getMatch: (id: string) => Promise<{ id: string, userLow: string, userHigh: string, unmatchedAt: Date | null, anonymisedAt: Date | null } | null> }} matching
 * @property {{ messagesPerMinute: number, maxLinksPerMessage: number, linksAfterMessages: number, chatScan?: boolean, retentionDays?: number | null }} settings
 * @property {{ now: () => Date }} clock
 * @property {{ count: (name: string, help: string, labels: Record<string, string>, n: number) => void, setGauge: (name: string, help: string, labels: Record<string, string>, n: number) => void }} metrics
 * @property {() => string} newId  Tombstone ids for deleted members (Phase 14).
 * @property {import('pino').Logger} logger
 * @property {GamesConfig} games
 * @property {{ enabled: (userId: string) => Promise<boolean> }} [meet]  Phase 34: the `meet_here.v1` flag for this person.
 * @property {(stores: ChatStores, conversationId: string, afterCommit: (fn: () => unknown) => void, emit?: (e: any, p: unknown) => Promise<unknown>) => Promise<unknown>} [onConversationClosed]  Set by wiring: a game ends with its conversation.
 */

/**
 * @typedef {object} GamesConfig
 * @property {(userId: string) => Promise<boolean>} enabled  The `chat.games.v1` flag for this person.
 * @property {() => Promise<boolean>} nudgesEnabled  The `chat.games.nudges` flag.
 * @property {number} inviteTtlHours
 * @property {number} invitesPerDay
 * @property {number} idleHours
 * @property {number} inactiveDays
 * @property {number} nudgesPerUserPerDay
 * @property {number} actionsPerMinute
 */

export {};
