// @ts-check

/** @typedef {Record<string, (...args: any[]) => Promise<any>>} StoreGroup */

/**
 * @typedef {object} AdminStores
 * @property {StoreGroup} staff  `admin.admin_users`
 * @property {StoreGroup} sessions  `admin.sessions` (Phase 14)
 * @property {StoreGroup} audit  `admin.audit_log` (append-only)
 * @property {StoreGroup} lawful  Lawful requests, approvals, disclosures (append-only) and packages (Phase 15A)
 * @property {StoreGroup} flags  `platform.feature_flags`
 * @property {StoreGroup} openings  Phase 33, Stage 6: `platform.college_openings`
 * @property {StoreGroup} platform  colleges and deletion progress (read-only)
 */

/**
 * @typedef {object} StaffMember
 * @property {string} id
 * @property {string} displayName
 * @property {'moderator' | 'admin'} role
 */

/**
 * @typedef {object} AdminDeps
 * @property {import('../../platform/use-case.js').UseCaseFactory} useCase
 * @property {import('../../platform/uow.js').UnitOfWork<AdminStores>} uow
 * @property {<T>(fn: (stores: AdminStores) => Promise<T>) => Promise<T>} read
 * @property {import('./adapters/crypto/node-crypto.js').AdminCrypto} crypto
 * @property {{ sign: (staff: StaffMember, sessionId: string) => Promise<{ token: string, expiresAt: Date }> }} tokens
 * @property {{ hit: (limits: { key: string, max: number, windowMs: number }[], options?: { failClosed?: boolean }) => Promise<void> }} rateLimiter
 * @property {any} identity  identity's public API
 * @property {any} profiles  profiles' public API
 * @property {any} safety  safety's public API
 * @property {any} [clubs]  clubs' public API (Phase 15B)
 * @property {any} [gossip]  gossip's public API (Phase 19)
 * @property {any} [search]  search's public API (Phase 21)
 * @property {any} [events]  events' staff API (Phase 23)
 * @property {any} [radar]  radar's campus-area staff API (Phase 29)
 * @property {any} [chat]  chat's public API (Phase 22: the game deck manager)
 * @property {any} [discovery]  discovery's public API (Phase 17: experiments, metrics, fairness)
 * @property {{ invalidate: () => Promise<void> }} flags
 * @property {(subject?: object) => Promise<{ available: boolean, phoneRequired?: boolean, blocks: string[] }>} [faceSignup]  Phase 30: the combined face sign-up check (ADR 0138); Phase 31: whether the phone step is required
 * @property {{ invalidate: () => void }} [opening]  Phase 33, Stage 6: the opening-date cache (forgotten after a change)
 * @property {{ broadcast: (event: string, payload: unknown) => void }} sockets
 * @property {any[]} panels  Every module's admin panels (filled during boot).
 * @property {Map<string, readonly string[]>} subscriptions  Event → consumer modules.
 * @property {{ ipAllowlist: string[], flagDefaults?: Record<string, boolean> }} settings
 * @property {{ now: () => Date }} clock
 * @property {() => string} newId
 * @property {import('pino').Logger} logger
 * @property {{ seal: (p: string | Buffer, aad: string) => Buffer, open: (s: Buffer, aad: string) => Buffer }} [pii]  Seals lawful packages (Phase 15A).
 * @property {(text: string) => string} [sha256]
 * @property {{ approvers: number, ttlHours: number }} [lawfulSettings]  LAWFUL_EXPORT_APPROVERS, LAWFUL_EXPORT_TTL_HOURS.
 */

export {};
