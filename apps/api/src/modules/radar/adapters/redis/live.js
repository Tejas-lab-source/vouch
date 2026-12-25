// @ts-check
import { cellCentre } from '../../domain/cell.js';

/**
 * `endsAt` is when the person's presence expires (Phase 29: the last accepted position plus the
 * presence TTL, never past `until`, the time Radar switches itself off; ADR 0132).
 * @typedef {{ sessionId: string, cluster: string, cell: string | null, accuracyM?: number, frozen?: boolean, endsAt: number, until?: number, pingedAt: number | null, hidden: boolean }} LiveSession
 */

/**
 * Live Radar state in Redis (Phase 18, ADR 0065). Positions exist here only as the centre of a
 * grid cell, for the length of a session. Every key either carries a TTL or is a set the
 * sweeper empties. Nothing here is a source of truth: if Redis is down the callers fail closed.
 *
 * Keys, per campus cluster `c` and user `u`:
 * - `radar:geo:c`   GEO set, member = user id, position = the cell centre
 * - `radar:exp:c`   sorted set, member = user id, score = session end (ms)
 * - `radar:u:u`     JSON `{ sessionId, cluster, cell, endsAt, pingedAt, hidden }`, TTL = session + 60 s
 * - `radar:ping:u`  the ping gate (`SET NX PX`)
 * - `radar:clusters` the clusters that ever held a member (a tiny set, for the sweeper)
 * - `radar:near:u`  the viewer's snapshot of who is around (ids and bands only), TTL = ping interval
 * - `radar:cells:u` a HyperLogLog of keyed cell tags seen in the hour (counts only, no cells), TTL 1 h
 * - `radar:cells24:u` the same over 24 h (the daily limit)
 * - `radar:freeze:u` set while the hourly cell limit freezes the user, TTL = the rest of the hour
 * - `radar:anom:u`  a sorted set of discarded-ping times in the last 24 h (no positions)
 * - `radar:wh:u`, `radar:wd:u` wave attempts in the last hour and day (counts); `radar:w:u:t` a wave
 *   already sent to one person this week (so a person gets one wave per week)
 * @param {import('ioredis').Redis} redis
 */
export function createLiveStore(redis) {
  const geoKey = (/** @type {string} */ c) => `radar:geo:${c}`;
  const expKey = (/** @type {string} */ c) => `radar:exp:${c}`;
  const userKey = (/** @type {string} */ u) => `radar:u:${u}`;
  const pingKey = (/** @type {string} */ u) => `radar:ping:${u}`;
  const nearKey = (/** @type {string} */ u) => `radar:near:${u}`;
  const cellsKey = (/** @type {string} */ u) => `radar:cells:${u}`;
  const cellsDayKey = (/** @type {string} */ u) => `radar:cells24:${u}`;
  const freezeKey = (/** @type {string} */ u) => `radar:freeze:${u}`;
  const anomKey = (/** @type {string} */ u) => `radar:anom:${u}`;
  const waveHourKey = (/** @type {string} */ u) => `radar:wh:${u}`;
  const waveDayKey = (/** @type {string} */ u) => `radar:wd:${u}`;
  const waveKey = (/** @type {string} */ u, /** @type {string} */ t) => `radar:w:${u}:${t}`;
  // Phase 29 (ADR 0134): the distinct places a person searched from (keyed tags, never cells),
  // the last place a search was allowed from, and each campus's activity map.
  const searchHourKey = (/** @type {string} */ u) => `radar:sh:${u}`;
  const searchDayKey = (/** @type {string} */ u) => `radar:sd:${u}`;
  const vantageKey = (/** @type {string} */ u) => `radar:vantage:${u}`;
  const mapKey = (/** @type {string} */ c) => `radar:map:${c}`;
  // Phase 29 (ADR 0136): who the person's latest search showed (internal ids, no positions).
  const shownKey = (/** @type {string} */ u) => `radar:shown:${u}`;
  const CLUSTERS = 'radar:clusters';
  const GRACE_MS = 60_000;

  /** @param {string} userId @returns {Promise<LiveSession | null>} */
  async function session(userId) {
    const raw = await redis.get(userKey(userId));
    if (!raw) return null;
    /** @type {LiveSession} */
    const value = JSON.parse(raw);
    // A session past its end is treated as over even before its TTL passes.
    return value.endsAt > Date.now() ? value : null;
  }

  /** @param {string} userId @param {LiveSession} value */
  async function save(userId, value) {
    const ttl = Math.max(1, value.endsAt - Date.now() + GRACE_MS);
    await redis.set(userKey(userId), JSON.stringify(value), 'PX', ttl);
  }

  return {
    session,

    /**
     * Starts a session: no position yet, so nobody sees the user until the first ping.
     * @param {string} userId @param {LiveSession} value
     */
    start: async (userId, value) => {
      await redis.del(pingKey(userId));
      await save(userId, value);
    },

    /**
     * Phase 29: Radar renewed. Only the ceiling moves; the presence expiry and the map are not
     * touched (they follow the last position).
     * @param {string} userId @param {LiveSession} value
     */
    renew: async (userId, value) => {
      await save(userId, value);
    },

    /**
     * The ping gate: true for the caller that may process a position now, false when one was
     * accepted less than `minMs` ago.
     * @param {string} userId @param {number} minMs
     */
    gate: async (userId, minMs) =>
      minMs <= 0 || (await redis.set(pingKey(userId), '1', 'PX', minMs, 'NX')) === 'OK',

    /**
     * Shows the user at a cell: the cell centre in the GEO set, the session end in the expiry
     * set, the session record updated. One transaction on the server.
     * @param {string} userId @param {LiveSession} value  `cell` is set.
     */
    place: async (userId, value) => {
      const cell = /** @type {string} */ (value.cell);
      const { lat, lng } = cellCentre(cell);
      const ttl = Math.max(1, value.endsAt - Date.now() + GRACE_MS);
      await redis
        .multi()
        .geoadd(geoKey(value.cluster), lng, lat, userId)
        .zadd(expKey(value.cluster), value.endsAt, userId)
        .sadd(CLUSTERS, value.cluster)
        .set(userKey(userId), JSON.stringify({ ...value, hidden: false, frozen: false }), 'PX', ttl)
        .exec();
    },

    /**
     * Removes the user from the GEO and expiry sets but keeps the session (a private place, the
     * hourly cell limit): hidden, not off.
     * @param {string} userId @param {LiveSession} value
     */
    hide: async (userId, value) => {
      await redis
        .multi()
        .zrem(geoKey(value.cluster), userId)
        .zrem(expKey(value.cluster), userId)
        .del(nearKey(userId))
        .exec();
      // A private place keeps NO cell, current or previous, in the session (owner decision).
      await save(userId, { ...value, cell: null, accuracyM: undefined, hidden: true });
    },

    /**
     * The hourly cell limit froze the user: out of the GEO and expiry sets like `hide`, but the
     * last accepted cell stays in the session so their own view is computed from it only.
     * The freeze lasts until the cell-count key (one hour from its first cell) expires.
     * @param {string} userId @param {LiveSession} value @param {number} ms
     */
    freeze: async (userId, value, ms) => {
      await redis
        .multi()
        .zrem(geoKey(value.cluster), userId)
        .zrem(expKey(value.cluster), userId)
        .set(freezeKey(userId), '1', 'PX', Math.max(1, ms))
        .exec();
      await save(userId, { ...value, frozen: true });
    },

    /** Milliseconds of freeze left, 0 when not frozen. @param {string} userId */
    frozenFor: async (userId) => Math.max(0, await redis.pttl(freezeKey(userId))),

    /**
     * Counts a cell tag in the viewer's hour and returns the distinct count so far and the time
     * left in the window. HyperLogLog: only a count can be read back, never a cell.
     * @param {string} userId @param {string} tag @param {number} windowMs @param {'hour' | 'day'} [scope]
     * @returns {Promise<{ count: number, leftMs: number }>}
     */
    noteCell: async (userId, tag, windowMs, scope = 'hour') => {
      const key = scope === 'day' ? cellsDayKey(userId) : cellsKey(userId);
      await redis.pfadd(key, tag);
      await redis.pexpire(key, windowMs, 'NX');
      const [count, left] = await Promise.all([redis.pfcount(key), redis.pttl(key)]);
      return { count, leftMs: Math.max(1, left) };
    },

    /**
     * Records a discarded implausible ping and returns how many fall in the last `windowMs`.
     * @param {string} userId @param {number} windowMs
     */
    noteAnomaly: async (userId, windowMs) => {
      const now = Date.now();
      const results = await redis
        .multi()
        .zadd(anomKey(userId), now, `${now}:${Math.random().toString(36).slice(2, 8)}`)
        .zremrangebyscore(anomKey(userId), '-inf', now - windowMs)
        .zcard(anomKey(userId))
        .pexpire(anomKey(userId), windowMs)
        .exec();
      return Number(results?.[2]?.[1] ?? 0);
    },

    /**
     * Counts one wave attempt (every request counts, whoever the target is) against the hourly
     * and the daily limit and says whether it is inside both. Only counts are kept.
     * @param {string} userId @param {number} hourMax @param {number} dayMax
     */
    takeWaveBudget: async (userId, hourMax, dayMax) => {
      const results = await redis
        .multi()
        .incr(waveHourKey(userId))
        .pexpire(waveHourKey(userId), 3_600_000, 'NX')
        .incr(waveDayKey(userId))
        .pexpire(waveDayKey(userId), 86_400_000, 'NX')
        .exec();
      return Number(results?.[0]?.[1] ?? 0) <= hourMax && Number(results?.[2]?.[1] ?? 0) <= dayMax;
    },

    /**
     * One wave per person per target per window: true the first time only.
     * @param {string} userId @param {string} targetId @param {number} windowMs
     */
    claimWave: async (userId, targetId, windowMs) =>
      (await redis.set(waveKey(userId, targetId), '1', 'PX', windowMs, 'NX')) === 'OK',

    /** Everything kept for a user, for account deletion. @param {string} userId */
    purge: async (userId) => {
      await redis.del(
        waveHourKey(userId),
        waveDayKey(userId),
        nearKey(userId),
        cellsKey(userId),
        cellsDayKey(userId),
        freezeKey(userId),
        anomKey(userId),
        pingKey(userId),
        searchHourKey(userId),
        searchDayKey(userId),
        vantageKey(userId),
        shownKey(userId),
      );
    },

    /**
     * Phase 29 (ADR 0134): may this person search from the place `tag` names? A place already
     * searched from in the window always may; a new one only below both limits, and only then is
     * it counted. Atomic, exact (small sets of keyed tags).
     * @param {string} userId @param {string} tag @param {number} hourMax @param {number} dayMax
     * @returns {Promise<boolean>}
     */
    noteSearchCell: async (userId, tag, hourMax, dayMax) =>
      Number(
        await redis.eval(
          `local h, d, t = KEYS[1], KEYS[2], ARGV[1]
          local newH = redis.call('SISMEMBER', h, t) == 0
          local newD = redis.call('SISMEMBER', d, t) == 0
          if newH and redis.call('SCARD', h) >= tonumber(ARGV[2]) then return 0 end
          if newD and redis.call('SCARD', d) >= tonumber(ARGV[3]) then return 0 end
          redis.call('SADD', h, t)
          redis.call('SADD', d, t)
          if redis.call('PTTL', h) < 0 then redis.call('PEXPIRE', h, 3600000) end
          if redis.call('PTTL', d) < 0 then redis.call('PEXPIRE', d, 86400000) end
          return 1`,
          2,
          searchHourKey(userId),
          searchDayKey(userId),
          tag,
          String(hourMax),
          String(dayMax),
        ),
      ) === 1,

    /** The last place a search was allowed from (a cell, live data only). @param {string} userId */
    vantage: async (userId) => redis.get(vantageKey(userId)),

    /**
     * Phase 29 (ADR 0136): replaces the set of people the latest search showed (only those a
     * Like or Pass may target). Expires with presence.
     * @param {string} userId @param {readonly string[]} ids @param {number} ttlMs
     */
    saveShown: async (userId, ids, ttlMs) => {
      const multi = redis.multi().del(shownKey(userId));
      if (ids.length > 0) multi.sadd(shownKey(userId), ...ids).pexpire(shownKey(userId), ttlMs);
      await multi.exec();
    },
    /** @param {string} userId @param {string} targetId */
    wasShown: async (userId, targetId) => (await redis.sismember(shownKey(userId), targetId)) === 1,

    /** @param {string} userId @param {string} cell */
    saveVantage: async (userId, cell) => {
      await redis.set(vantageKey(userId), cell, 'PX', 24 * 3600 * 1000);
    },

    /**
     * Phase 29 (ADR 0135): the cells of everyone present in a campus now (visible, not hidden,
     * not frozen, not expired). Only for counting per area; never returned.
     * @param {string} cluster
     * @returns {Promise<{ userId: string, cell: string }[]>}
     */
    present: async (cluster) => {
      const now = Date.now();
      const ids = await redis.zrangebyscore(expKey(cluster), now, '+inf');
      if (ids.length === 0) return [];
      const raws = await redis.mget(ids.map(userKey));
      /** @type {{ userId: string, cell: string }[]} */
      const out = [];
      for (const [i, id] of ids.entries()) {
        const raw = raws.at(i);
        if (!raw) continue;
        /** @type {LiveSession} */
        const s = JSON.parse(raw);
        if (s.cluster === cluster && s.cell && !s.hidden && !s.frozen && s.endsAt > now) {
          out.push({ userId: id, cell: s.cell });
        }
      }
      return out;
    },

    /** @param {string} cluster */
    map: async (cluster) => {
      const raw = await redis.get(mapKey(cluster));
      return raw ? JSON.parse(raw) : null;
    },

    /** @param {string} cluster @param {unknown} value @param {number} ttlMs */
    saveMap: async (cluster, value, ttlMs) => {
      await redis.set(mapKey(cluster), JSON.stringify(value), 'PX', ttlMs);
    },

    /**
     * The viewer's snapshot of who was around at their last accepted ping (ids and bands).
     * @param {string} viewerId
     * @returns {Promise<{ sessionId: string, pingedAt: number, cell?: string, items: { id: string, band: 'very_close' | 'nearby' | 'around', now: boolean }[] } | null>}
     */
    snapshot: async (viewerId) => {
      const raw = await redis.get(nearKey(viewerId));
      return raw ? JSON.parse(raw) : null;
    },

    /**
     * @param {string} viewerId @param {object} value @param {number} ttlMs
     */
    saveSnapshot: async (viewerId, value, ttlMs) => {
      await redis.set(nearKey(viewerId), JSON.stringify(value), 'PX', Math.max(1, ttlMs));
    },

    /**
     * The live sessions of many users, in one round trip (read-time eligibility). Missing or
     * expired sessions are absent.
     * @param {readonly string[]} userIds
     * @returns {Promise<Map<string, LiveSession>>}
     */
    sessions: async (userIds) => {
      const found = new Map();
      if (userIds.length === 0) return found;
      const raws = await redis.mget(userIds.map(userKey));
      const now = Date.now();
      for (const [i, id] of userIds.entries()) {
        const raw = raws.at(i);
        if (!raw) continue;
        /** @type {LiveSession} */
        const value = JSON.parse(raw);
        if (value.endsAt > now) found.set(id, value);
      }
      return found;
    },

    /**
     * Ends the session at once: out of both sets, session record and ping gate deleted. Safe to
     * repeat (consumers call it from the inbox). `clusterHint` covers a lost session record.
     * @param {string} userId @param {string | null} [clusterHint]
     */
    end: async (userId, clusterHint = null) => {
      const live = await redis.get(userKey(userId));
      /** @type {Set<string>} */
      const clusters = new Set();
      if (clusterHint) clusters.add(clusterHint);
      if (live) clusters.add(JSON.parse(live).cluster);
      const multi = redis.multi();
      for (const c of clusters) multi.zrem(geoKey(c), userId).zrem(expKey(c), userId);
      multi.del(userKey(userId), pingKey(userId), nearKey(userId));
      await multi.exec();
    },

    /**
     * Members within `radiusM` of a point, nearest first, with the cell centre they are stored at
     * and the session end. Expired sessions are dropped here, before the sweeper runs.
     * @param {string} cluster @param {{ lat: number, lng: number }} centre
     * @param {number} radiusM @param {number} limit
     * @returns {Promise<{ userId: string, lat: number, lng: number }[]>}
     */
    around: async (cluster, centre, radiusM, limit) => {
      const found = /** @type {[string, [string, string]][]} */ (
        await redis.call(
          'GEOSEARCH',
          geoKey(cluster),
          'FROMLONLAT',
          String(centre.lng),
          String(centre.lat),
          'BYRADIUS',
          String(radiusM),
          'm',
          'ASC',
          'COUNT',
          String(limit),
          'WITHCOORD',
        )
      );
      if (found.length === 0) return [];
      const ends = await redis.zmscore(
        expKey(cluster),
        found.map(([id]) => id),
      );
      const now = Date.now();
      return found
        .map(([userId, [lng, lat]], i) => ({
          userId,
          lng: Number(lng),
          lat: Number(lat),
          endsAt: Number(ends.at(i) ?? 0),
        }))
        .filter((m) => m.endsAt > now)
        .map(({ userId, lat, lng }) => ({ userId, lat, lng }));
    },

    /**
     * The sweeper: removes members whose session ended, in batches. Cost follows the number of
     * expired members. Returns how many were removed.
     * @param {number} [batch]
     */
    sweep: async (batch = 500) => {
      let removed = 0;
      for (const cluster of await redis.smembers(CLUSTERS)) {
        for (;;) {
          const ids = await redis.zrangebyscore(
            expKey(cluster),
            '-inf',
            Date.now(),
            'LIMIT',
            0,
            batch,
          );
          if (ids.length === 0) break;
          await redis
            .multi()
            .zrem(geoKey(cluster), ...ids)
            .zrem(expKey(cluster), ...ids)
            .exec();
          removed += ids.length;
          if (ids.length < batch) break;
        }
      }
      return removed;
    },
  };
}

/** @typedef {ReturnType<typeof createLiveStore>} LiveStore */
