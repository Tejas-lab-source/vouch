// @ts-check
import { createHash } from 'node:crypto';
import { importJWK, SignJWT } from 'jose';
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { makeAdmin } from '../application/admin.js';
import { createAdminCrypto } from './crypto/node-crypto.js';
import { createAdminStores } from './pg/stores.js';

/**
 * Signs admin access tokens: audience `vouch:admin`, `amr` [pwd, otp, mfa], the role, and
 * `ADMIN_TOKEN_TTL_MINUTES` (60), and `sid`, the admin session checked on every request (Phase
 * 14). There is no refresh token: staff sign in again.
 * @param {{ keys: import('../../../platform/config.js').JwtKey[], activeKid: string, ttlMinutes: number, clock: { now: () => Date } }} options
 */
export function createAdminTokenSigner({ keys, activeKid, ttlMinutes, clock }) {
  const active = keys.find((key) => key.kid === activeKid);
  /** @type {Promise<any> | null} */
  let privateKey = null;
  return {
    /** @param {import('../ports.js').StaffMember} staff @param {string} sessionId */
    async sign(staff, sessionId) {
      if (!active?.privateJwk) throw new Error(`no private key for the active kid ${activeKid}`);
      privateKey ??= importJWK(/** @type {import('jose').JWK} */ (active.privateJwk), 'EdDSA');
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
      const token = await new SignJWT({
        amr: ['pwd', 'otp', 'mfa'],
        role: staff.role,
        sid: sessionId,
      })
        .setProtectedHeader({ alg: 'EdDSA', kid: activeKid, typ: 'JWT' })
        .setIssuer('vouch')
        .setAudience('vouch:admin')
        .setSubject(staff.id)
        .setIssuedAt(Math.floor(now.getTime() / 1000))
        .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
        .sign(await privateKey);
      return { token, expiresAt };
    },
  };
}

/**
 * @param {any} ctx  Registry context.
 * @returns {import('../ports.js').AdminDeps}
 */
export function buildAdminDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('admin', createAdminStores),
    read: (fn) => db.read('admin', (/** @type {any} */ tx) => fn(createAdminStores(tx))),
    crypto: createAdminCrypto({
      totpKey: config.ADMIN_TOTP_KEY ? Buffer.from(config.ADMIN_TOTP_KEY, 'base64') : null,
      emailHmacSecret: config.EMAIL_HMAC_SECRET,
    }),
    tokens: createAdminTokenSigner({
      keys: config.jwtKeys,
      activeKid: config.JWT_ACTIVE_KID,
      ttlMinutes: config.ADMIN_TOKEN_TTL_MINUTES,
      clock,
    }),
    rateLimiter: ctx.rateLimiter,
    identity: ctx.deps.identity,
    profiles: ctx.deps.profiles,
    safety: ctx.deps.safety,
    // Phase 15B: club access, clubs and posts (the clubs module's staff API).
    clubs: ctx.deps.clubs,
    // Phase 19: Gossip review, takedown, reveal, nicknames and blocklist (gossip's staff API).
    gossip: ctx.deps.gossip,
    // Phase 21: the Search anomaly queue (search's staff API).
    search: ctx.deps.search,
    // Phase 23: Events staff API (host applications, approvals, rating flags, catalog).
    events: ctx.deps.events,
    // Phase 22: the chat game deck manager (chat's staff API).
    chat: ctx.deps.chat,
    // Phase 17, Stage 4: experiments, metrics and fairness (discovery's staff API).
    discovery: ctx.deps.discovery,
    flags: ctx.flags,
    sockets: ctx.sockets,
    panels: ctx.adminPanels,
    subscriptions: ctx.subscriptions,
    settings: {
      ipAllowlist: config.ADMIN_IP_ALLOWLIST ?? [],
      // Every runtime flag the apps read, with the server default that applies while no flag is
      // stored, so the admin Flags page can show and toggle flags that were never saved.
      flagDefaults: {
        'club.feed': config.FEED_ENABLED ?? true,
        'feed.v2': config.FEED_V2_ENABLED ?? false,
        'college_hub.v1': config.COLLEGE_HUB_ENABLED ?? false,
        'clubs.v1': config.CLUBS_ENABLED ?? false,
        'onboarding.v2': config.ONBOARDING_V2_ENABLED ?? false,
        'events.v1': config.EVENTS_ENABLED ?? false,
        'events.trips': config.EVENTS_TRIPS_ENABLED ?? false,
        'events.private_venues': config.EVENTS_PRIVATE_VENUES_ENABLED ?? false,
        'search.v1': config.SEARCH_ENABLED ?? false,
        'search.cross_college': config.SEARCH_CROSS_COLLEGE_ENABLED ?? false,
        'chat.games.v1': config.CHAT_GAMES_ENABLED ?? false,
        'chat.games.nudges': config.CHAT_GAMES_NUDGES_ENABLED ?? false,
        'radar.v1': config.RADAR_ENABLED ?? false,
        'gossip.v1': config.GOSSIP_ENABLED ?? false,
      },
    },
    clock,
    newId: ctx.newId,
    logger: logger.child({ module: 'admin' }),
    // Phase 15A, Stage 5 (ADR 0036): lawful packages are sealed with the PII key.
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    sha256: (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex'),
    lawfulSettings: {
      approvers: config.LAWFUL_EXPORT_APPROVERS ?? 2,
      ttlHours: config.LAWFUL_EXPORT_TTL_HOURS ?? 24,
    },
  };
}

/** @param {import('../ports.js').AdminDeps} deps */
export const buildAdminHandlers = (deps) => makeAdmin(deps);
