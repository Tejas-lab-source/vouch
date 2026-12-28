// @ts-check
import { ServiceError } from '@vouch/contracts';
import { REFRESH_TOKEN_TTL_MS } from '../domain/session.js';

export { publicRevokeReason } from '../domain/session.js';

/**
 * Creates a session (one refresh token) for a device, inside the caller's transaction.
 * @param {import('../ports.js').IdentityStores} stores
 * @param {Pick<import('../ports.js').IdentityDeps, 'crypto' | 'newId' | 'clock'>} deps
 * @param {{ userId: string, deviceId: string, familyId?: string }} session
 * @returns {Promise<{ sessionId: string, familyId: string, refreshToken: string, refreshTokenExpiresAt: Date }>}
 */
export async function startSession(
  stores,
  { crypto, newId, clock },
  { userId, deviceId, familyId },
) {
  const now = clock.now();
  const sessionId = newId();
  const refreshToken = crypto.randomToken();
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
  const family = familyId ?? newId();
  await stores.sessions.insert({
    id: sessionId,
    userId,
    deviceId,
    familyId: family,
    tokenHash: crypto.hashToken(refreshToken),
    createdAt: now,
    expiresAt,
  });
  return { sessionId, familyId: family, refreshToken, refreshTokenExpiresAt: expiresAt };
}

/**
 * The token pair returned to clients. `refreshToken` is removed by the route for cookie transport.
 * @param {import('../ports.js').TokenIssuer} tokens
 * `pendingReview` (Phase 10) marks the access token of an account waiting for ID-card review:
 * the platform then allows only the routes such an account may use.
 * `familyId` (Phase 15A) is the `fid` claim: revocation markers and socket rooms are per family.
 * @param {{ userId: string, sessionId: string, familyId?: string, refreshToken: string, refreshTokenExpiresAt: Date, pendingReview?: boolean, studentVerified?: boolean }} session
 */
export async function tokenPair(
  tokens,
  {
    userId,
    sessionId,
    familyId,
    refreshToken,
    refreshTokenExpiresAt,
    pendingReview = false,
    studentVerified,
  },
) {
  const access = await tokens.issueAccessToken({
    userId,
    sessionId,
    familyId,
    pendingReview,
    ...(studentVerified === undefined ? {} : { studentVerified }),
  });
  return {
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    refreshToken,
    refreshTokenExpiresAt: refreshTokenExpiresAt.toISOString(),
  };
}

/**
 * The session check for sensitive routes (Phase 14): an access token stays valid for up to 15
 * minutes after its session is revoked, so these routes also check the session itself.
 * @param {Pick<import('../ports.js').IdentityDeps, 'read'>} deps
 */
export function makeSessionGuard({ read }) {
  /** @param {import('../../../platform/use-case.js').CallContext} ctx */
  async function requireLiveSession(ctx) {
    const { userId, sessionId } = ctx.actor ?? {};
    const live =
      typeof userId === 'string' &&
      typeof sessionId === 'string' &&
      (await read((stores) => stores.sessions.isLive(sessionId, userId)));
    if (!live) {
      throw new ServiceError('UNAUTHENTICATED', { message: 'This session has been signed out.' });
    }
  }
  /**
   * Wraps a use-case handler so it runs only for a live session.
   * @template {(input: any, ctx: import('../../../platform/use-case.js').CallContext) => Promise<any>} H
   * @param {H} handler @returns {H}
   */
  const sensitive = (handler) =>
    /** @type {H} */ (
      async (input, ctx) => {
        await requireLiveSession(ctx);
        return handler(input, ctx);
      }
    );
  return { requireLiveSession, sensitive };
}

/**
 * Phase 30 (ADR 0141): the `sv` hint of a new access token. The server never trusts it: every
 * locked surface looks the status up (platform/student-status.js).
 * @param {{ status: string, verificationMethod?: string | null }} user
 */
export const studentVerifiedOf = (user) =>
  user.status === 'active' &&
  ['college_email', 'id_card'].includes(user.verificationMethod ?? 'college_email');
