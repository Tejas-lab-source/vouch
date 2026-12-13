// @ts-check
import { createHash, randomInt } from 'node:crypto';

// No 0/O or 1/I, so a code read aloud or copied by hand is unambiguous.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Phase 26 (stage D): one-time club invite codes. Only the hash is stored.
 * @returns {{ make: () => string, hash: (code: string) => string }}
 */
export function makeInviteCodes() {
  return {
    /** A new code, e.g. "K7QM-3XRA". */
    make() {
      let raw = '';
      for (let i = 0; i < 8; i += 1) raw += CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
      return `${raw.slice(0, 4)}-${raw.slice(4)}`;
    },
    /** The stored hash of a code as typed: case and the hyphen do not matter. */
    hash: (code) =>
      createHash('sha256')
        .update(`club-invite:${code.replace('-', '').toUpperCase()}`)
        .digest('hex'),
  };
}
