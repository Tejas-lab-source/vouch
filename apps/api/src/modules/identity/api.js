// @ts-check
import { makeSessionGuard, publicRevokeReason } from './application/sessions.js';
import { makeUserQueries } from './application/users.js';
import { makeGraduation } from './application/graduation.js';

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
 * - `graduationOf(userId)`: `{ gradYear, status, dueAt }` (Phase 15A).
 * @param {import('./ports.js').IdentityDeps} deps
 */
export function createIdentityApi(deps) {
  const graduation = makeGraduation(/** @type {any} */ (deps));
  return {
    ...makeUserQueries(deps),
    requireLiveSession: makeSessionGuard(deps).requireLiveSession,
    /** @param {string} sessionId @param {string} userId */
    sessionLiveness: async (sessionId, userId) => {
      const answer = await deps.read((stores) => stores.sessions.liveness(sessionId, userId));
      return answer.live
        ? { live: true }
        : { live: false, reason: publicRevokeReason(answer.reason) };
    },
    /** Graduation state for the user's own profile (ADR 0038). @param {string} userId */
    graduationOf: (userId) => graduation.graduationFor(userId),
    /** @param {string} userId */
    pushTokensOf: (userId) => deps.read((stores) => stores.devices.pushTokensOf(userId)),
    /** @param {string} token */
    removePushToken: (token) =>
      deps.uow.run(async ({ stores }) => stores.devices.clearPushToken(token)),
  };
}
