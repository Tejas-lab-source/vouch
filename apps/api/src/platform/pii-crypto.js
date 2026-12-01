// @ts-check
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Field and object encryption for personal data (ADR 0030): contact data (email, phone) and
 * verification images (reference photo, ID card, the best liveness frame). AES-256-GCM with a
 * random 96-bit IV and an AAD that binds the ciphertext to its owner and purpose, so a sealed
 * value copied onto another row does not decrypt.
 *
 * Format (version 1): `0x01 ‖ len(keyId) ‖ keyId ‖ iv(12) ‖ tag(16) ‖ ciphertext`. The key id
 * makes rotation possible: new values use the active key; retired keys still decrypt.
 *
 * Decryption is never called directly by business code: each module goes through its own
 * `decrypt with purpose` helper, which writes `platform.pii_access_log` in the same
 * transaction (see `logPiiAccess`).
 */

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** The development key: stable across restarts so local data stays readable. Refused in production by the env contract. */
const DEV_KEY = createHash('sha256').update('vouch-development-pii-key').digest();

/**
 * @param {{ keyId: string, key?: string, retired?: readonly string[] }} options
 *   `key` and each retired `id:key` are base64 32-byte keys. Without `key`, the development
 *   key is used (never in production: the env contract requires PII_ENCRYPTION_KEY).
 */
export function createPiiCrypto({ keyId, key, retired = [] }) {
  /** @type {Map<string, Buffer>} */
  const keys = new Map();
  for (const entry of retired) {
    const [id, value] = entry.split(':');
    if (id && value) keys.set(id, Buffer.from(value, 'base64'));
  }
  const active = key ? Buffer.from(key, 'base64') : DEV_KEY;
  if (active.length !== 32) throw new Error('PII_ENCRYPTION_KEY must be 32 bytes');
  keys.set(keyId, active);
  const idBytes = Buffer.from(keyId, 'utf8');

  return {
    keyId,
    /**
     * @param {Buffer | string} plaintext
     * @param {string} aad  Binds the value to its context, e.g. `identity.email:<userId>`.
     * @returns {Buffer}
     */
    seal(plaintext, aad) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv('aes-256-gcm', active, iv);
      cipher.setAAD(Buffer.from(aad, 'utf8'));
      const body = Buffer.concat([
        cipher.update(typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext),
        cipher.final(),
      ]);
      return Buffer.concat([
        Buffer.from([VERSION, idBytes.length]),
        idBytes,
        iv,
        cipher.getAuthTag(),
        body,
      ]);
    },
    /**
     * @param {Buffer} sealed
     * @param {string} aad  Must equal the AAD used to seal.
     * @returns {Buffer}
     */
    open(sealed, aad) {
      if (sealed.length < 2 || sealed[0] !== VERSION) throw new Error('unknown PII envelope');
      const idLength = sealed[1] ?? 0;
      const id = sealed.subarray(2, 2 + idLength).toString('utf8');
      const secret = keys.get(id);
      if (!secret) throw new Error(`no PII key ${id}`);
      let at = 2 + idLength;
      const iv = sealed.subarray(at, (at += IV_BYTES));
      const tag = sealed.subarray(at, (at += TAG_BYTES));
      const decipher = createDecipheriv('aes-256-gcm', secret, iv);
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(sealed.subarray(at)), decipher.final()]);
    },
    /** The key id a sealed value was made with (rotation finds old ones). @param {Buffer} sealed */
    keyIdOf(sealed) {
      return sealed.subarray(2, 2 + (sealed[1] ?? 0)).toString('utf8');
    },
  };
}

/** @typedef {ReturnType<typeof createPiiCrypto>} PiiCrypto */

/**
 * The purposes for which personal data may be decrypted (ADR 0030). Anything else is refused.
 * @typedef {'login_alert' | 'appeal' | 'lawful_request' | 'grievance' | 'verification_review' | 'face_match' | 'security_notice' | 'user_export'} PiiPurpose
 */
export const PII_PURPOSES = Object.freeze(
  /** @type {const} */ ([
    'login_alert',
    'appeal',
    'lawful_request',
    'grievance',
    'verification_review',
    'face_match',
    'security_notice',
    'user_export',
    'club_notice',
    'club_review',
  ]),
);

/**
 * Records one decryption in `platform.pii_access_log` (append-only), in the caller's
 * transaction, so the access and the work that needed it commit together.
 * @param {import('postgres').TransactionSql} tx
 * @param {{ subjectId: string, kind: string, purpose: PiiPurpose, actorType: 'system' | 'staff' | 'user', actorId?: string | null, reference?: string | null, at: Date }} entry
 */
export async function logPiiAccess(tx, entry) {
  if (!PII_PURPOSES.includes(entry.purpose))
    throw new Error(`refused PII purpose ${entry.purpose}`);
  await tx`INSERT INTO platform.pii_access_log
      (subject_id, data_kind, purpose, actor_type, actor_id, reference, accessed_at)
    VALUES (${entry.subjectId}, ${entry.kind}, ${entry.purpose}, ${entry.actorType},
      ${entry.actorId ?? null}, ${entry.reference ?? null}, ${entry.at})`;
}
