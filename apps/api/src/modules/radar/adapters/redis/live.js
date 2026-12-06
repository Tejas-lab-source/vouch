// @ts-check
import { cellCentre } from '../../domain/cell.js';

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
 * @param {import('ioredis').Redis} redis
 */
export function createLiveStore(redis) {
  const geoKey = (/** @type {string} */ c) => `radar:geo:${c}`;
  const expKey = (/** @type {string} */ c) => `radar:exp:${c}`;
  const userKey = (/** @type {string} */ u) => `radar:u:${u}`;
  const pingKey = (/** @type {string} */ u) => `radar:ping:${u}`;
  const CLUSTERS = 'radar:clusters';
  const GRACE_MS = 60_000;

  /** @typedef {{ sessionId: string, cluster: string, cell: string | null, endsAt: number, pingedAt: number | null, hidden: boolean }} LiveSession */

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
        .set(userKey(userId), JSON.stringify({ ...value, hidden: false }), 'PX', ttl)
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
        .exec();
      await save(userId, { ...value, hidden: true });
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
      multi.del(userKey(userId), pingKey(userId));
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
