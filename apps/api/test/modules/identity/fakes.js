// @ts-check
import { ServiceError } from '@vouch/contracts';
import { createIdGenerator } from '../../../src/platform/ids.js';
import { createIdentityCrypto } from '../../../src/modules/identity/adapters/crypto/node-crypto.js';
import { createPiiCrypto } from '../../../src/platform/pii-crypto.js';

export const COLLEGE = {
  id: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f',
  clusterId: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e60',
  emailDomains: ['northfield.example.edu'],
};
export const NOW = new Date('2026-11-21T10:00:00Z');

/**
 * In-memory identity dependencies for use-case tests. Everything is inspectable.
 * @param {{ codes?: string[], limiter?: 'ok' | 'down' | 'limited', otpDown?: boolean, inviteOnly?: boolean, sessionsMax?: number }} [options]
 */
export function fakeDeps({
  codes = ['123456'],
  limiter = 'ok',
  otpDown = false,
  inviteOnly = false,
  sessionsMax = 1,
} = {}) {
  let nowMs = NOW.getTime();
  /** A clock tests can move forward with `advance(ms)`. */
  const clock = { now: () => new Date(nowMs) };
  /** @param {number} ms */
  const advance = (ms) => {
    nowMs += ms;
  };
  const real = createIdentityCrypto({ emailHmacSecret: 'x'.repeat(32) });
  let codeIndex = 0;
  const state = {
    users: /** @type {Map<string, any>} */ (new Map()),
    sessions: /** @type {Map<string, any>} */ (new Map()),
    devices: /** @type {Map<string, any>} */ (new Map()),
    consents: /** @type {any[]} */ ([]),
    bannedEmails: /** @type {Map<string, any>} */ (new Map()),
    deletedAccounts: /** @type {Map<string, any>} */ (new Map()),
    bannedPhones: /** @type {Map<string, any>} */ (new Map()),
    appealTokens: /** @type {Map<string, any>} */ (new Map()),
    sms: /** @type {{ to: string, code: string }[]} */ ([]),
    inviteCodes: /** @type {Map<string, any>} */ (new Map()),
    otp: /** @type {Map<string, { codeHash: string, attempts: number }>} */ (new Map()),
    sent: /** @type {{ to: string, code: string }[]} */ ([]),
    alerts: /** @type {{ to: string, platform: string, notMeUrl: string }[]} */ ([]),
    announced: /** @type {{ familyIds: readonly string[], reason: string }[]} */ ([]),
    securityActions: /** @type {Map<string, any>} */ (new Map()),
    events: /** @type {{ name: string, payload: any }[]} */ ([]),
    limiterCalls: /** @type {any[]} */ ([]),
  };

  /** @type {import('../../../src/modules/identity/ports.js').IdentityStores} */
  const stores = {
    // Phase 33: the waitlist is covered by the integration tests (real Postgres).
    waitlist: {
      upsert: async () => {},
      remove: async () => 0,
    },
    // Phase 26: campus use cases are covered by the integration tests (real Postgres).
    campus: {
      contextOf: async () => null,
      campusesOf: async () => [],
      setIfUnset: async () => false,
      set: async () => {},
      pendingOf: async () => null,
      insertRequest: async () => {},
      cancelPending: async () => false,
      requestForUpdate: async () => null,
      decide: async () => {},
      listRequests: async () => [],
      requestsSince: async () => 0,
    },
    users: {
      findByEmailHmac: async (h) =>
        [...state.users.values()].find((u) => u.emailHmac?.equals(h)) ?? null,
      findById: async (id) => state.users.get(id) ?? null,
      findManyByIds: async (ids) => ids.map((id) => state.users.get(id)).filter(Boolean),
      findManyByPublicIds: async (publicIds) =>
        [...state.users.values()].filter((u) => publicIds.includes(u.publicId)),
      insert: async (u) =>
        void state.users.set(u.id, {
          verificationMethod: 'college_email',
          graduationStatus: 'ok',
          emailEnc: null,
          securityReverifyAt: null,
          ...u,
          deletedAt: null,
        }),
      setEmailEnc: async (id, emailEnc) => {
        const u = state.users.get(id);
        if (u && !u.emailEnc) u.emailEnc = emailEnc;
      },
      setGraduation: async (id, { gradYear, status, verifiedAt }) =>
        void Object.assign(state.users.get(id), {
          gradYear,
          graduationStatus: status,
          ...(verifiedAt ? { graduationVerifiedAt: verifiedAt } : {}),
        }),
      graduationCandidates: async (_now, _rules, limit) =>
        [...state.users.values()]
          .filter(
            (u) =>
              u.verificationMethod === 'college_email' &&
              u.status === 'active' &&
              u.gradYear !== null &&
              u.graduationStatus !== 'lapsed',
          )
          .slice(0, limit),
      findByPhoneHmac: async (h) =>
        [...state.users.values()].find((u) => u.phoneHmac?.equals(h)) ?? null,
      setPhone: async (id, { phoneHmac, phoneEnc, at }) => {
        const taken = [...state.users.values()].some(
          (u) => u.id !== id && u.phoneHmac?.equals(phoneHmac),
        );
        if (taken) throw Object.assign(new Error('unique'), { code: '23505' });
        Object.assign(state.users.get(id), { phoneHmac, phoneEnc, phoneVerifiedAt: at });
      },
      setSecurityReverify: async (id, at) =>
        void Object.assign(state.users.get(id), { securityReverifyAt: at }),
      markDeleted: async (id, at) => {
        const u = state.users.get(id);
        if (u.emailHmac && !state.deletedAccounts.has(id)) {
          state.deletedAccounts.set(id, {
            userId: id,
            emailHmac: u.emailHmac,
            phoneHmac: u.phoneHmac ?? null,
            deletedAt: at,
          });
        }
        Object.assign(u, {
          status: 'deleted',
          deletedAt: at,
          emailHmac: null,
          phoneHmac: null,
        });
      },
      setStatus: async (id, status) => void Object.assign(state.users.get(id), { status }),
      confirmStudent: async (id, collegeId) =>
        void Object.assign(state.users.get(id), { verificationMethod: 'id_card', collegeId }),
      setErasureDeferred: async (id, at) =>
        void Object.assign(state.users.get(id), { erasureDeferredAt: at }),
      deletedBefore: async (cutoff, limit) =>
        [...state.users.values()]
          .filter((u) => u.status === 'deleted' && u.deletedAt < cutoff)
          .slice(0, limit),
    },
    sessions: {
      insert: async (s) =>
        void state.sessions.set(s.id, {
          ...s,
          replacedBy: null,
          revokedAt: null,
          revokedReason: null,
        }),
      findByTokenHashForUpdate: async (h) =>
        [...state.sessions.values()].find((s) => s.tokenHash.equals(h)) ?? null,
      findById: async (id) => state.sessions.get(id) ?? null,
      findByIdForUpdate: async (id) => state.sessions.get(id) ?? null,
      isLive: async (id, userId) => {
        const s = state.sessions.get(id);
        if (!s || s.userId !== userId) return false;
        if (!s.revokedAt) return true;
        return (
          s.replacedBy !== null &&
          [...state.sessions.values()].some((f) => f.familyId === s.familyId && !f.revokedAt)
        );
      },
      liveness: async (id, userId) => {
        const live = await stores.sessions.isLive(id, userId);
        const s = state.sessions.get(id);
        if (live || !s || s.userId !== userId) return { live, reason: null };
        const reasons = [...state.sessions.values()]
          .filter(
            (f) => f.familyId === s.familyId && f.revokedReason && f.revokedReason !== 'rotated',
          )
          .map((f) => f.revokedReason);
        return { live: false, reason: reasons.at(-1) ?? null };
      },
      markRotated: async (id, replacedBy, at) =>
        void Object.assign(state.sessions.get(id), {
          replacedBy,
          revokedAt: at,
          revokedReason: 'rotated',
        }),
      revokeFamily: async (familyId, at, reason) =>
        revokeWhere((s) => s.familyId === familyId, at, reason),
      revokeAllForUser: async (userId, at, reason) =>
        revokeWhere((s) => s.userId === userId, at, reason),
      revokeAllForDevice: async (deviceId, at, reason) =>
        revokeWhere((s) => s.deviceId === deviceId, at, reason),
      revokeOlderFamilies: async (userId, currentFamilyId, keep, at, reason) => {
        /** @type {Map<string, number>} */
        const newest = new Map();
        for (const s of state.sessions.values()) {
          if (s.userId !== userId || s.revokedAt || s.familyId === currentFamilyId) continue;
          newest.set(s.familyId, Math.max(newest.get(s.familyId) ?? 0, s.createdAt.getTime()));
        }
        const kept = [...newest.entries()]
          .sort((a, b) => b[1] - a[1] || (b[0] > a[0] ? 1 : -1))
          .slice(0, keep - 1)
          .map(([familyId]) => familyId)
          .concat(currentFamilyId);
        return revokeWhere((s) => s.userId === userId && !kept.includes(s.familyId), at, reason);
      },
    },
    devices: {
      findByInstall: async (userId, installHash) =>
        [...state.devices.values()].find(
          (d) => d.userId === userId && !d.revokedAt && d.installHash?.equals(installHash),
        ) ?? null,
      hasAny: async (userId) => [...state.devices.values()].some((d) => d.userId === userId),
      insert: async (d) =>
        void state.devices.set(d.id, {
          installHash: null,
          ...d,
          createdAt: d.at,
          lastSeenAt: d.at,
          revokedAt: null,
          pushToken: null,
        }),
      listActive: async (userId) =>
        [...state.devices.values()].filter((d) => d.userId === userId && !d.revokedAt),
      findForUser: async (id, userId) =>
        state.devices.get(id)?.userId === userId ? state.devices.get(id) : null,
      revoke: async (id, at) => void Object.assign(state.devices.get(id), { revokedAt: at }),
      setPushToken: async (id, pushToken) =>
        void Object.assign(state.devices.get(id), { pushToken }),
      touch: async (id, at) => void Object.assign(state.devices.get(id), { lastSeenAt: at }),
      pushTokensOf: async (userId) =>
        [...state.devices.values()]
          .filter((d) => d.userId === userId && !d.revokedAt && d.pushToken)
          .map((d) => d.pushToken),
      clearPushToken: async (token) => {
        const holders = [...state.devices.values()].filter((d) => [token].includes(d.pushToken));
        for (const d of holders) d.pushToken = null;
        return holders.length;
      },
    },
    deletedAccounts: {
      findByUser: async (userId) => state.deletedAccounts.get(userId) ?? null,
    },
    bannedEmails: {
      insert: async (b) => void state.bannedEmails.set(b.banId, b),
      removeByBan: async (banId) => void state.bannedEmails.delete(banId),
      isBanned: async (emailHmac, now) =>
        [...state.bannedEmails.values()].some(
          (b) => b.emailHmac.equals(emailHmac) && (!b.expiresAt || b.expiresAt > now),
        ),
    },
    bannedPhones: {
      insert: async (b) => void state.bannedPhones.set(b.banId, b),
      removeByBan: async (banId) => void state.bannedPhones.delete(banId),
      isBanned: async (phoneHmac, now) =>
        [...state.bannedPhones.values()].some(
          (b) => b.phoneHmac.equals(phoneHmac) && (!b.expiresAt || b.expiresAt > now),
        ),
    },
    appealTokens: {
      insert: async (t) => void state.appealTokens.set(t.tokenHash.toString('hex'), t),
      resolve: async (h, now) => {
        const t = state.appealTokens.get(h.toString('hex'));
        return t && t.expiresAt > now ? t.userId : null;
      },
      purge: async (before) => {
        let n = 0;
        for (const [k, t] of state.appealTokens) {
          if (t.expiresAt < before) {
            state.appealTokens.delete(k);
            n += 1;
          }
        }
        return n;
      },
    },
    inviteCodes: {
      insert: async (c) =>
        void state.inviteCodes.set(c.codeHash.toString('hex'), { ...c, uses: 0, revokedAt: null }),
      findUsable: async (h, collegeId, now) => {
        const c = state.inviteCodes.get(h.toString('hex'));
        const usable =
          c &&
          c.collegeId === collegeId &&
          !c.revokedAt &&
          (!c.expiresAt || c.expiresAt > now) &&
          (c.maxUses === null || c.uses < c.maxUses);
        return usable ? c.id : null;
      },
      redeem: async (h, collegeId, now) => {
        const id = await stores.inviteCodes.findUsable(h, collegeId, now);
        if (id) state.inviteCodes.get(h.toString('hex')).uses += 1;
        return id;
      },
    },
    consents: {
      insert: async (c) => void state.consents.push(c),
      listForUser: async (userId) =>
        state.consents
          .filter((c) => c.userId === userId)
          .map((c) => ({
            noticeVersion: c.noticeVersion,
            purposes: c.purposes,
            grantedAt: c.at,
            withdrawnAt: c.withdrawnAt ?? null,
            textVersion: c.textVersion ?? null,
          })),
      withdrawPurpose: async (userId, purpose, at) => {
        let n = 0;
        for (const c of state.consents) {
          if (c.userId === userId && c.purposes.includes(purpose) && !c.withdrawnAt) {
            c.withdrawnAt = at;
            n += 1;
          }
        }
        return n;
      },
    },
    legalHolds: {
      insert: async () => {},
      active: async () => [],
      release: async () => null,
    },
    retainedContacts: { find: async () => null, purge: async () => 0 },
    piiAccess: { log: async () => {} },
    securityActions: {
      insert: async (a) =>
        void state.securityActions.set(a.id, {
          ...a,
          createdAt: a.at,
          usedAt: null,
        }),
      findByTokenHashForUpdate: async (h) =>
        [...state.securityActions.values()].find((a) => a.tokenHash.equals(h)) ?? null,
      markUsed: async (id, at) => void Object.assign(state.securityActions.get(id), { usedAt: at }),
    },
  };

  /** @param {(s: any) => boolean} match @param {Date} at @param {string} reason */
  function revokeWhere(match, at, reason) {
    /** @type {Set<string>} */
    const families = new Set();
    for (const s of state.sessions.values())
      if (match(s) && !s.revokedAt) {
        s.revokedAt = at;
        s.revokedReason = reason;
        families.add(s.familyId);
      }
    return [...families];
  }

  const down = () => {
    throw new Error('redis down');
  };

  /** @type {import('../../../src/modules/identity/ports.js').IdentityDeps} */
  const deps = {
    useCase: /** @type {any} */ (
      (/** @type {string} */ _name, /** @type {any} */ handler) => handler
    ),
    uow: {
      run: (fn) =>
        fn(
          /** @type {any} */ ({
            tx: null,
            stores,
            emit: async (/** @type {any} */ event, /** @type {unknown} */ payload) => {
              state.events.push({ name: event.name, payload: event.payload.parse(payload) });
              return state.events.length;
            },
          }),
        ),
    },
    read: (fn) => fn(stores),
    otpStore: {
      save: async (key, codeHash) =>
        otpDown ? down() : void state.otp.set(key, { codeHash, attempts: 0 }),
      get: async (key) => (otpDown ? down() : (state.otp.get(key) ?? null)),
      addFailedAttempt: async (key) => {
        const record = state.otp.get(key);
        if (!record) return Number.MAX_SAFE_INTEGER;
        record.attempts += 1;
        return record.attempts;
      },
      consume: async (key) => state.otp.delete(key),
    },
    colleges: { all: async () => [COLLEGE] },
    inviteOnly: async (collegeId) => inviteOnly && collegeId === COLLEGE.id,
    crypto: { ...real, randomCode: () => codes[codeIndex++ % codes.length] ?? '000000' },
    tokens: {
      issueAccessToken: async ({ userId, sessionId }) => ({
        token: `access:${userId}:${sessionId}`,
        expiresAt: new Date(NOW.getTime() + 900_000),
      }),
    },
    email: {
      sendOtp: async ({ to, code }) => void state.sent.push({ to, code }),
      sendLoginAlert: async ({ to, platform, notMeUrl }) =>
        void state.alerts.push({ to, platform, notMeUrl }),
    },
    captcha: { verify: async (token) => token !== 'bad-captcha' },
    sms: { name: 'test', sendOtp: async ({ to, code }) => void state.sms.push({ to, code }) },
    rateLimiter: {
      hit: async (limits, options) => {
        state.limiterCalls.push({ limits, options });
        if (limiter === 'down' && options?.failClosed)
          throw new ServiceError('TEMPORARILY_UNAVAILABLE');
        if (limiter === 'limited') throw new ServiceError('RATE_LIMITED');
      },
    },
    limits: {
      otpEmail15m: 3,
      otpEmailDay: 10,
      otpIpHour: 300,
      otpDeviceHour: 5,
      verifyIp15m: 300,
      refreshSessionHour: 60,
      refreshReuseGraceMs: 30_000,
      phoneOtpHour: 3,
      phoneOtpDay: 6,
      smsDailyCap: 2000,
    },
    clock,
    newId: createIdGenerator({ clock }),
    privacyNoticeVersion: '2026-11',
    idCardFallback: true,
    exporters: new Map(),
    revocations: {
      announce: async (familyIds, reason) => {
        if (familyIds.length > 0) state.announced.push({ familyIds, reason });
      },
    },
    sessionsMax,
    pii: createPiiCrypto({ keyId: 'k1' }),
    loginAlerts: { enabled: true, webAppUrl: 'https://app.example.test', linkTtlMs: 24 * 3600_000 },
    graduation: { date: '07-01', reminderDays: 30, requireAtSignup: true },
    appealTokenTtlMs: 30 * 60 * 1000,
  };
  return { deps, state, advance };
}

export const SIGNUP = {
  birthDate: '2005-01-31',
  gradYear: 2028,
  consent: { noticeVersion: '2026-11', purposes: ['matching'] },
};
export const CTX = { actor: null, ip: '203.0.113.7' };
