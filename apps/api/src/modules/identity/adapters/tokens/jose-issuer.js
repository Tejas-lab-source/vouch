// @ts-check
import { importJWK, SignJWT } from 'jose';
import { ACCESS_TOKEN_TTL_MS } from '../../domain/session.js';

/**
 * Signs 15-minute EdDSA access tokens with the active key (`JWT_ACTIVE_KID`). Claims: `sub`
 * (the caller's internal user id), `sid` (session id), `fid` (its refresh-token family, Phase
 * 15A: socket rooms and revocation markers use it), `iss` vouch, `aud` vouch:user, and `pr`
 * (true while the account waits for ID-card review, Phase 10), and `sv` (Phase 30: whether the
 * account was a verified student when the token was made; a hint, never trusted by the server).
 * @param {{ keys: import('../../../../platform/config.js').JwtKey[], activeKid: string, clock: { now: () => Date } }} options
 * @returns {Promise<import('../../ports.js').TokenIssuer>}
 */
export async function createTokenIssuer({ keys, activeKid, clock }) {
  const active = keys.find((key) => key.kid === activeKid);
  if (!active?.privateJwk) {
    throw new Error(
      `JWT_SIGNING_KEYS has no private key for the active kid ${activeKid}; run pnpm dev:keys locally`,
    );
  }
  const privateKey = await importJWK(
    /** @type {import('jose').JWK} */ (active.privateJwk),
    'EdDSA',
  );
  return {
    async issueAccessToken({
      userId,
      sessionId,
      familyId,
      pendingReview = false,
      studentVerified,
    }) {
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);
      const token = await new SignJWT({
        sid: sessionId,
        ...(familyId ? { fid: familyId } : {}),
        ...(pendingReview ? { pr: true } : {}),
        // Phase 30 (ADR 0141): a hint for clients only; the server looks the status up.
        ...(studentVerified === undefined ? {} : { sv: studentVerified }),
      })
        .setProtectedHeader({ alg: 'EdDSA', kid: activeKid, typ: 'JWT' })
        .setIssuer('vouch')
        .setAudience('vouch:user')
        .setSubject(userId)
        .setIssuedAt(Math.floor(now.getTime() / 1000))
        .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
        .sign(privateKey);
      return { token, expiresAt };
    },
  };
}
