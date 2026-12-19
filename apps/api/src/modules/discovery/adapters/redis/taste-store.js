// @ts-check
import { SCALE, SELECTIVITY_MIN, SELECTIVITY_WINDOW, SWIPES } from '../../domain/taste.js';

/** @param {string} uid */
export const tasteKey = (uid) => `discovery:taste:${uid}`;
/** The last swipes (1 like, 0 pass), newest first: the selectivity window. @param {string} uid */
export const windowKey = (uid) => `discovery:tastewin:${uid}`;
/** @param {string} uid */
export const summaryKey = (uid) => `discovery:tastesum:${uid}`;
/** Students whose counters changed since the last snapshot. */
export const DIRTY_KEY = 'discovery:taste:dirty';
/** Students who turned "Personalise my deck" off. */
export const OFF_KEY = 'discovery:taste:off';

/**
 * One command per event (ADR 0060). KEYS: counters, window, dirty set, off set. ARGV: uid, kind
 * (s shown, l like, p pass), selectivity threshold, ttl seconds, window size, then pairs of
 * feature and count. Returns 0 (off), -1 (no counters in Redis: reload them first) or 1.
 * Counters are fields `<feature>|s` (shown) and `<feature>|l` (liked, in hundredths).
 */
const UPDATE = `
if redis.call('SISMEMBER', KEYS[4], ARGV[1]) == 1 then return 0 end
if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
local kind = ARGV[2]
local weight = ${SCALE}
if kind ~= 's' then
  local recent = redis.call('LRANGE', KEYS[2], 0, tonumber(ARGV[5]) - 1)
  local likes = 0
  for _, v in ipairs(recent) do if v == '1' then likes = likes + 1 end end
  local n = #recent
  local threshold = tonumber(ARGV[3])
  if n >= ${SELECTIVITY_MIN} then
    local rate = likes / n
    if rate > threshold then
      weight = math.max(0, math.floor(${SCALE} * (1 - rate) / (1 - threshold) + 0.5))
    end
  end
  redis.call('LPUSH', KEYS[2], kind == 'l' and '1' or '0')
  redis.call('LTRIM', KEYS[2], 0, tonumber(ARGV[5]) - 1)
  redis.call('EXPIRE', KEYS[2], tonumber(ARGV[4]))
  redis.call('HINCRBY', KEYS[1], '${SWIPES}|s', 1)
end
for i = 6, #ARGV, 2 do
  local f, c = ARGV[i], tonumber(ARGV[i + 1])
  if kind == 's' then
    redis.call('HINCRBY', KEYS[1], f .. '|s', c)
  elseif kind == 'l' then
    redis.call('HINCRBY', KEYS[1], f .. '|l', weight * c)
  end
end
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
redis.call('SADD', KEYS[3], ARGV[1])
return 1
`;

/** Puts counters back from Postgres, only when Redis has none. KEYS: counters. ARGV: ttl, then pairs of field and value. */
const RESTORE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'v', '1')
for i = 2, #ARGV, 2 do redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1]) end
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
return 1
`;

/**
 * Taste counters and summaries in Redis (ADR 0060).
 * @param {{ redis: import('ioredis').Redis, ttlSeconds: number, threshold: number }} deps
 * @returns {import('../../ports.js').TasteStore}
 */
export function createTasteStore({ redis, ttlSeconds, threshold }) {
  const r = /** @type {any} */ (redis);
  r.defineCommand('tasteUpdate', { numberOfKeys: 4, lua: UPDATE });
  r.defineCommand('tasteRestore', { numberOfKeys: 1, lua: RESTORE });

  return {
    update: async (uid, kind, pairs) => {
      const result = Number(
        await r.tasteUpdate(
          tasteKey(uid),
          windowKey(uid),
          DIRTY_KEY,
          OFF_KEY,
          uid,
          kind,
          String(threshold),
          String(ttlSeconds),
          String(SELECTIVITY_WINDOW),
          ...pairs.flatMap(([feature, count]) => [feature, String(count)]),
        ),
      );
      return result === 0 ? 'off' : result === -1 ? 'missing' : 'ok';
    },

    restore: async (uid, rows) => {
      await r.tasteRestore(
        tasteKey(uid),
        String(ttlSeconds),
        ...rows.flatMap((row) => [
          `${row.feature}|s`,
          String(row.shown),
          `${row.feature}|l`,
          String(row.liked),
        ]),
      );
    },

    takeDirty: async (count) => {
      const ids = await redis.spop(DIRTY_KEY, count);
      return Array.isArray(ids) ? ids : ids ? [ids] : [];
    },

    markDirty: async (uids) => {
      // redis-ttl: permanent by design: the work set of the taste snapshot job, drained by it.
      if (uids.length > 0) await redis.sadd(DIRTY_KEY, ...uids);
    },

    counters: async (uid) => {
      const hash = await redis.hgetall(tasteKey(uid));
      if (Object.keys(hash).length === 0) return null;
      /** @type {Map<string, { shown: number, liked: number }>} */
      const out = new Map();
      for (const [field, value] of Object.entries(hash)) {
        const [feature, which] = [field.slice(0, field.lastIndexOf('|')), field.slice(-1)];
        if (feature === 'v' || feature === '') continue;
        const entry = out.get(feature) ?? { shown: 0, liked: 0 };
        if (which === 's') entry.shown = Number(value);
        else if (which === 'l') entry.liked = Number(value);
        out.set(feature, entry);
      }
      return out;
    },

    putSummary: async (uid, summary) => {
      await redis.set(summaryKey(uid), JSON.stringify(summary), 'EX', ttlSeconds);
    },

    summaries: async (uids) => {
      if (uids.length === 0) return new Map();
      const values = await redis.mget(uids.map(summaryKey));
      return new Map(
        uids.map((uid, i) => {
          const raw = values.at(i);
          return [uid, raw ? JSON.parse(raw) : null];
        }),
      );
    },

    offAmong: async (uids) => {
      if (uids.length === 0) return new Set();
      const flags = await redis.smismember(OFF_KEY, ...uids);
      return new Set(uids.filter((_, i) => flags.at(i) === 1));
    },

    setOff: async (uid, off) => {
      // redis-ttl: permanent by design: one small set (opted-out ids), rebuilt from Postgres.
      await (off ? redis.sadd(OFF_KEY, uid) : redis.srem(OFF_KEY, uid));
    },

    replaceOff: async (uids) => {
      const batch = redis.multi().del(OFF_KEY);
      // redis-ttl: permanent by design (see above); this rebuilds it.
      if (uids.length > 0) batch.sadd(OFF_KEY, ...uids);
      await batch.exec();
    },

    clear: async (uid) => {
      await redis
        .multi()
        .del(tasteKey(uid), windowKey(uid), summaryKey(uid))
        .srem(DIRTY_KEY, uid)
        .exec();
    },

    memory: async () => {
      const info = await redis.info('memory');
      const lines = new Map(
        info.split('\r\n').map((line) => /** @type {[string, string]} */ (line.split(':'))),
      );
      const used = Number(lines.get('used_memory') ?? 0);
      const max = Number(lines.get('maxmemory') ?? 0);
      return { used, max, ratio: max > 0 ? used / max : null };
    },
  };
}
