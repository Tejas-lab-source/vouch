// @ts-check

export const BUFFER_KEY = 'matching:passes:buffer';
/** @param {string} uid */
export const pendingKey = (uid) => `matching:passes:pending:${uid}`;
/** Pending sets outlive a flush comfortably; written passes are excluded by SQL anyway. */
const PENDING_TTL_SECONDS = 3600;
/** Phase 33 (Stage 5): the swiper's last pass, kept just long enough to undo it. */
export const lastKey = (/** @type {string} */ uid) => `matching:passes:last:${uid}`;
const LAST_TTL_SECONDS = 30;
/** Phase 33: a pass taken back after it left the buffer; the write job skips it. */
export const undoneKey = (/** @type {string} */ uid, /** @type {string} */ target) =>
  `matching:passes:undone:${uid}:${target}`;
const UNDONE_TTL_SECONDS = 600;

/**
 * KEYS: last, buffer, pending, undone. ARGV: targetId, notBefore (ISO), undone TTL.
 * Returns 'buffer' (removed before it was written), 'written' (already on its way to
 * Postgres) or 'none'. Either way the pair is marked, so a write job holding it skips it.
 */
const UNDO_LAST = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 'none' end
local pass = cjson.decode(raw)
if pass.targetId ~= ARGV[1] or pass.swipedAt < ARGV[2] then return 'none' end
redis.call('DEL', KEYS[1])
redis.call('SREM', KEYS[3], ARGV[1])
redis.call('SET', KEYS[4], '1', 'EX', tonumber(ARGV[3]))
if redis.call('LREM', KEYS[2], 1, raw) > 0 then return 'buffer' end
return 'written'
`;

/**
 * `PassBuffer` on Redis: a list of passes to write, and per swiper a set of targets still
 * waiting, which the deck builder excludes (owner decision, Phase 8).
 * @param {{ redis: import('ioredis').Redis }} deps
 * @returns {import('../../ports.js').PassBuffer}
 */
export function createPassBuffer({ redis }) {
  return {
    push: async (pass) => {
      const raw = JSON.stringify(pass);
      const results = await redis
        .multi()
        .sadd(pendingKey(pass.swiperId), pass.targetId)
        .expire(pendingKey(pass.swiperId), PENDING_TTL_SECONDS)
        .rpush(BUFFER_KEY, raw)
        .set(lastKey(pass.swiperId), raw, 'EX', LAST_TTL_SECONDS)
        // A new pass for a pair taken back earlier is a real pass again.
        .del(undoneKey(pass.swiperId, pass.targetId))
        .exec();
      return Number(results?.at(2)?.[1] ?? 0);
    },
    undoLast: async (swiperId, targetId, notBefore) =>
      /** @type {'buffer' | 'written' | 'none'} */ (
        await redis.eval(
          UNDO_LAST,
          4,
          lastKey(swiperId),
          BUFFER_KEY,
          pendingKey(swiperId),
          undoneKey(swiperId, targetId),
          targetId,
          notBefore,
          String(UNDONE_TTL_SECONDS),
        )
      ),
    undoneAmong: async (batch) => {
      if (batch.length === 0) return new Set();
      const flags = await redis.mget(...batch.map((p) => undoneKey(p.swiperId, p.targetId)));
      return new Set(batch.flatMap((p, i) => (flags.at(i) ? [`${p.swiperId}:${p.targetId}`] : [])));
    },
    take: async (count) => {
      const items = await redis.lpop(BUFFER_KEY, count);
      return (items ?? []).map((item) => JSON.parse(item));
    },
    pendingFor: async (swiperId) => new Set(await redis.smembers(pendingKey(swiperId))),
    settle: async (passes) => {
      if (passes.length === 0) return;
      const batch = redis.multi();
      for (const p of passes) batch.srem(pendingKey(p.swiperId), p.targetId);
      await batch.exec();
    },
    forget: async (userId) => {
      await redis.del(pendingKey(userId), lastKey(userId));
    },
  };
}
