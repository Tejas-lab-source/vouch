// @ts-check
import { makeRadarConsentQuery } from './application/radar-consent.js';
import { makeGossipConsentQuery } from './application/gossip-consent.js';
import { makeSessionGuard, publicRevokeReason } from './application/sessions.js';
import { makeUserQueries } from './application/users.js';
import { makeCampus } from './application/campus.js';
import { makeGraduation } from './application/graduation.js';
import { makeLegal } from './application/legal.js';
import { collectPersonalData } from './application/account.js';

/**
 * Public in-process API of identity. Other modules call only this.
 * - `getUser(id)`: `{ id, publicId, collegeId, status, birthDate }` or null.
 * - `getUsersByIds(ids)`: the same view for many users.
 * - `getUsersByPublicIds(publicIds)`: the same view, looked up by public id (Phase 7).
 * - `assertActive(id)`: throws FORBIDDEN unless the account is active
 *   (`ACCOUNT_PENDING_REVIEW` while an ID-card review is pending).
 * - `pushTokensOf(userId)`: push tokens of the user's signed-in devices (Phase 10).
 * - `removePushToken(token)`: forgets a token the push provider reported invalid.
 * - `requireLiveSession(ctx)`: UNAUTHENTICATED unless the caller's session is still live, for
 *   sensitive routes of other modules (Phase 14).
 * - `sessionLiveness(sessionId, userId)`: `{ live, reason }` from Postgres, for the platform's
 *   per-request session check (ADR 0031). `reason` is what the client is told.
 * - `radarConsentOf(userId)`: whether the user holds the current Radar consent (Phase 18).
 * - `getUserCampusContext(userId)`, `campusAdmin` (Phase 26): college, campus and the change queue.
 * - `graduationOf(userId)`: `{ gradYear, status, dueAt }` (Phase 15A).
 * - `placeLegalHold`, `releaseLegalHold`, `activeLegalHolds`, `contactsForLawfulRequest`
 *   (Phase 15A, ADR 0036): for the admin lawful-request tool only; decryptions are logged.
 * @param {import('./ports.js').IdentityDeps} deps
 */
export function createIdentityApi(deps) {
  const graduation = makeGraduation(/** @type {any} */ (deps));
  const legal = makeLegal(deps);
  const campus = makeCampus(deps);
  return {
    /** Phase 26: `{ cluster, college, campus, campuses, needsCampus, label }` or null. */
    getUserCampusContext: campus.getUserCampusContext,
    /** Phase 26: the campus change queue, for the admin module (audited). */
    campusAdmin: campus.staff,
    placeLegalHold: legal.placeHold,
    releaseLegalHold: legal.releaseHold,
    activeLegalHolds: legal.activeHolds,
    contactsForLawfulRequest: legal.contactsFor,
    /**
     * Phase 15A (ADR 0037): the public grievance form uses identity's bot check and email.
     * @param {string} token @param {string} ip
     */
    verifyCaptcha: (token, ip) => deps.captcha.verify(token, ip),
    /** @param {{ to: string, subject: string, text: string }} message */
    sendNotice: async (message) => {
      if (!deps.email.sendNotice) throw new Error('email provider cannot send notices');
      await deps.email.sendNotice(message);
    },
    /** The DPDP export of an account, for a lawful request's package (no session). @param {string} userId */
    personalDataOf: (userId) => collectPersonalData(/** @type {any} */ (deps), userId),
    ...makeUserQueries(deps),
    requireLiveSession: makeSessionGuard(deps).requireLiveSession,
    /** @param {string} sessionId @param {string} userId */
    sessionLiveness: async (sessionId, userId) => {
      const answer = await deps.read((stores) => stores.sessions.liveness(sessionId, userId));
      return answer.live
        ? { live: true }
        : { live: false, reason: publicRevokeReason(answer.reason) };
    },
    /**
     * What safety needs to run Path 2 (Phase 15A): how the account verifies, whether its phone
     * is verified, and whether it gave the biometric consent (and has not withdrawn it).
     * @param {string} userId
     */
    verificationFacts: async (userId) =>
      deps.read(async (stores) => {
        const user = await stores.users.findById(userId);
        if (!user) return null;
        const consents = await stores.consents.listForUser(userId);
        return {
          status: user.status,
          verificationMethod: user.verificationMethod ?? 'college_email',
          phoneVerified: Boolean(/** @type {any} */ (user).phoneVerifiedAt),
          biometricConsent: consents.some(
            (c) => c.purposes.includes('biometric') && c.withdrawnAt === null,
          ),
          collegeId: user.collegeId,
          gradYear: user.gradYear,
          birthDate: user.birthDate,
        };
      }),
    /**
     * Phase 15A (ADR 0035): the banned account an appeal-only token belongs to, or null when
     * it is unknown or expired. The token works nowhere else.
     * @param {string} token
     */
    resolveAppealToken: async (token) =>
      deps.read((stores) =>
        stores.appealTokens.resolve(
          deps.crypto.hashToken(token),
          /** @type {{ now: () => Date }} */ (deps.clock).now(),
        ),
      ),
    // Phase 18 (ADR 0070): `radarConsentOf(userId)`.
    ...makeRadarConsentQuery(deps),
    // Phase 19 (ADR 0072): `gossipConsentOf(userId)`.
    ...makeGossipConsentQuery(deps),
    /** Graduation state for the user's own profile (ADR 0038). @param {string} userId */
    graduationOf: (userId) => graduation.graduationFor(userId),
    /** @param {string} userId */
    pushTokensOf: (userId) => deps.read((stores) => stores.devices.pushTokensOf(userId)),
    /** @param {string} token */
    removePushToken: (token) =>
      deps.uow.run(async ({ stores }) => stores.devices.clearPushToken(token)),
  };
}
