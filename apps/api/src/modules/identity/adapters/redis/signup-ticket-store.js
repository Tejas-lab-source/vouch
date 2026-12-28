// @ts-check

// Restores a ticket only if no ticket holds the key (a claimed one is never duplicated).
const RESTORE = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  return redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
end
return false`;

/**
 * Phase 30 (ADR 0138): single-use sign-up tickets. Key `identity:signup:{sha256 of the ticket}`
 * (the ticket itself is never stored), value the sealed phone and its HMAC, with the ticket's
 * lifetime. `claim` uses GETDEL, so exactly one request gets a ticket.
 * @param {{ redis: import('ioredis').Redis }} deps
 * @returns {import('../../ports.js').SignupTicketStore}
 */
export function createSignupTicketStore({ redis }) {
  const keyOf = (/** @type {string} */ hash) => `identity:signup:${hash}`;
  /** @param {string | null} raw */
  const parse = (raw) => (raw ? JSON.parse(raw) : null);
  return {
    async save(hash, ticket, ttlMs) {
      await redis.set(keyOf(hash), JSON.stringify(ticket), 'PX', ttlMs);
    },
    async peek(hash) {
      return parse(await redis.get(keyOf(hash)));
    },
    async claim(hash) {
      return parse(await redis.getdel(keyOf(hash)));
    },
    async restore(hash, ticket, ttlMs) {
      await redis.eval(RESTORE, 1, keyOf(hash), JSON.stringify(ticket), String(ttlMs));
    },
  };
}
