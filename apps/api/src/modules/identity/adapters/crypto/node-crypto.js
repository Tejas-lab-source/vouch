// @ts-check
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { formatCode } from '../../domain/otp.js';

/**
 * Cryptographic primitives for identity, keyed by the server secret.
 * @param {{ emailHmacSecret: string, phoneHmacSecret?: string }} options  Without
 *   `phoneHmacSecret` (development only; required in production) a key derived from the email
 *   secret is used.
 * @returns {import('../../ports.js').IdentityCrypto}
 */
export function createIdentityCrypto({ emailHmacSecret, phoneHmacSecret }) {
  const phoneKey =
    phoneHmacSecret ?? createHmac('sha256', emailHmacSecret).update('vouch-phone').digest('hex');
  return {
    hmacEmail: (address) => createHmac('sha256', emailHmacSecret).update(address).digest(),
    hashCode: (emailHmac, code) =>
      createHmac('sha256', emailHmacSecret)
        .update(emailHmac)
        .update(':')
        .update(code)
        .digest('base64url'),
    hashToken: (token) => createHash('sha256').update(token).digest(),
    sha256Hex: (text) => createHash('sha256').update(text).digest('hex'),
    safeEqual: (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)),
    randomCode: () => formatCode(randomInt(0, 1_000_000)),
    randomToken: () => randomBytes(32).toString('base64url'),
    randomPublicId: () => randomBytes(16).toString('base64url'),
    hmacPhone: (e164) => createHmac('sha256', phoneKey).update(e164).digest(),
    hmacInstall: (userId, installId) =>
      createHmac('sha256', emailHmacSecret).update(`install:${userId}:${installId}`).digest(),
  };
}
