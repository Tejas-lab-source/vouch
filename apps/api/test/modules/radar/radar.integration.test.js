// @ts-check
import { RADAR_CONSENT_VERSION } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLiveStore } from '../../../src/modules/radar/adapters/redis/live.js';
import { encodeCell } from '../../../src/modules/radar/domain/cell.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, startBackend, WAIT_MS } from '../phase10/harness.js';

/** About one grid cell (150 m) in degrees of latitude. */
const CELL = 0.00137;
const HOME = { lat: 12.9716, lng: 77.5946 };
/** A position with many digits, so a leak of it anywhere is unmistakable (the sentinel scan). */
const SENTINEL = { lat: 12.34567891, lng: 77.87654321 };
const REASON = 'SENTINEL-REASON-7731 three reporters in seven days';

/** @param {number} cells @param {number} [accuracyM] */
const north = (cells, accuracyM = 20) => ({
  lat: HOME.lat + cells * CELL,
  lng: HOME.lng,
  accuracyM,
});

/**
 * Radar backend, part 1 (Phase 18, Stage 2): consent and the explicit visibility choice, the
 * session and position, private zones, and that every event which must end a session does, at
 * once, for every way the person could still appear in a result.
 */
describe('radar session, position, zones and events (Phase 18, Stage 2)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;
  /** @type {string[]} */
  const logLines = [];
  /** @type {ReturnType<typeof createLiveStore>} */
  let live;
  /** @type {import('ioredis').Redis} */
  let redis;

  beforeAll(async () => {
    b = await startBackend(
      {
        RADAR_ENABLED: 'true',
        RADAR_PING_MIN_SECONDS: '1',
        RADAR_ZONES_MAX: '3',
        RADAR_MAX_SPEED_MPS: '200',
      },
      { logStream: { write: (line) => void logLines.push(line) } },
    );
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
    redis = b.app.platform.redis.command;
    live = createLiveStore(redis);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /**
   * A user with a complete profile who has given the Radar consent and chosen who sees them.
   * @param {{ visibility?: 'matches_only' | 'all_students' | 'nobody' | null, consent?: boolean }} [opts]
   */
  async function radarUser({ visibility = 'matches_only', consent = true } = {}) {
    const user = await b.signUp();
    await b.completeProfile(user);
    if (consent) {
      const given = await b.call('POST', '/v1/me/consents/radar', {
        token: user.token,
        body: { textVersion: RADAR_CONSENT_VERSION },
      });
      expect(given.status).toBe(200);
    }
    if (visibility) {
      const set = await b.call('PUT', '/v1/me/radar-settings', {
        token: user.token,
        body: { visibility },
      });
      expect(set.status).toBe(200);
    }
    return user;
  }
  /** @param {{ token: string }} user @param {Record<string, unknown>} [body] */
  const start = (user, body = {}) =>
    b.call('POST', '/v1/radar/session', { token: user.token, body });
  /** @param {{ token: string }} user @param {Record<string, number>} position */
  const ping = (user, position) =>
    b.call('PUT', '/v1/radar/position', { token: user.token, body: position });
  /** Who Radar's live search finds around a point (what `nearby` reads in Stage 3). @param {{ lat: number, lng: number }} at */
  const around = async (at) => (await live.around(CLUSTER, at, 1000, 300)).map((m) => m.userId);
  /** @param {string} id */
  const sessionKey = (id) => redis.exists(`radar:u:${id}`);
  const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

  it('needs the consent, then an explicit visibility choice; there is no default in the code or the column', async () => {
    const user = await radarUser({ visibility: null, consent: false });
    const settings = await b.call('GET', '/v1/me/radar-settings', { token: user.token });
    expect(settings.body).toMatchObject({
      visibility: null,
      consent: false,
      consentVersion: RADAR_CONSENT_VERSION,
      privateZones: 0,
    });
    // 1. no consent
    expect((await start(user)).body.error.code).toBe('CONSENT_REQUIRED');
    // A consent for an old text version is refused.
    const old = await b.call('POST', '/v1/me/consents/radar', {
      token: user.token,
      body: { textVersion: '2020-old' },
    });
    expect(old.status).toBe(400);
    expect(
      (
        await b.call('POST', '/v1/me/consents/radar', {
          token: user.token,
          body: { textVersion: RADAR_CONSENT_VERSION },
        })
      ).status,
    ).toBe(200);
    // 2. consent but no choice yet: a clear error, not a default
    const unchosen = await start(user);
    expect(unchosen.status).toBe(409);
    expect(unchosen.body.error.code).toBe('RADAR_VISIBILITY_REQUIRED');
    // 3. "nobody" is a choice, but it is not "on Radar"
    await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'nobody' },
    });
    expect((await start(user)).body.error.code).toBe('RADAR_VISIBILITY_REQUIRED');
    // 4. an explicit choice starts the session
    await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'all_students' },
    });
    const started = await start(user);
    expect(started.status).toBe(200);
    expect(started.body).toMatchObject({ state: 'visible', visibility: 'all_students' });
    // The settings column has no default (the person's first screen must ask).
    const [column] = await b.infra
      .admin`SELECT column_default, is_nullable FROM information_schema.columns
      WHERE table_schema = 'radar' AND table_name = 'settings' AND column_name = 'visibility'`;
    expect(column).toMatchObject({ column_default: null, is_nullable: 'YES' });
    // A settings row is only written by an explicit PUT: a fresh user has none.
    const fresh = await b.signUp();
    expect(
      await b.infra.admin`SELECT 1 FROM radar.settings WHERE user_id = ${fresh.id}`,
    ).toHaveLength(0);
    // The old name of the visibility is gone from the contract.
    const stale = await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'verified_students' },
    });
    expect(stale.status).toBe(400);
  }, 120_000);

  it('a position needs a session, enough accuracy and at most one a minimum interval; only the cell is kept', async () => {
    const user = await radarUser();
    expect((await ping(user, north(0))).body.error.code).toBe('RADAR_NOT_ACTIVE');
    await start(user);
    const poor = await ping(user, north(0, 500));
    expect(poor.status).toBe(422);
    expect(poor.body.error.code).toBe('RADAR_ACCURACY_TOO_LOW');
    expect(await around(HOME)).not.toContain(user.id);
    const first = await ping(user, north(0));
    expect(first.body).toMatchObject({ state: 'visible' });
    expect(Object.keys(first.body).sort()).toEqual(['endsAt', 'state', 'visibility']);
    expect(await around(HOME)).toContain(user.id);
    // Too soon: the answer is the current state, the stored cell is unchanged.
    const cell = JSON.parse((await redis.get(`radar:u:${user.id}`)) ?? '{}').cell;
    expect(cell).toBe(encodeCell(HOME.lat, HOME.lng));
    const soon = await ping(user, north(1));
    expect(soon.status).toBe(200);
    expect(JSON.parse((await redis.get(`radar:u:${user.id}`)) ?? '{}').cell).toBe(cell);
    // After the interval it moves.
    await pause(1_100);
    expect((await ping(user, north(1))).status).toBe(200);
    expect(JSON.parse((await redis.get(`radar:u:${user.id}`)) ?? '{}').cell).toBe(
      encodeCell(north(1).lat, HOME.lng),
    );
    // Stopping removes the person at once, and a second stop changes nothing.
    expect((await b.call('DELETE', '/v1/radar/session', { token: user.token })).body.state).toBe(
      'off',
    );
    expect(await around(north(1))).not.toContain(user.id);
    expect((await b.call('DELETE', '/v1/radar/session', { token: user.token })).status).toBe(200);
  }, 120_000);

  it('Phase 29: the Phase 18 session route is Radar ON; endsAt is when it switches itself off (12 h)', async () => {
    const user = await radarUser();
    // The requested length is ignored (ADR 0132): Radar stays on until off or the ceiling.
    const long = await start(user, { minutes: 240 });
    const hours = (Date.parse(long.body.endsAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);
    const off = await b.call('DELETE', '/v1/radar/session', { token: user.token });
    expect(off.body).toMatchObject({ state: 'off', endsAt: null });
  }, 120_000);

  it('private zones: invisible in the marked cell and its 8 neighbours, visible two cells away; hashes only', async () => {
    const user = await radarUser();
    await start(user);
    const zoneId = b.app.platform.newId();
    const made = await b.call('PUT', `/v1/me/radar/private-zones/${zoneId}`, {
      token: user.token,
      body: north(0),
    });
    expect(made.status).toBe(200);
    expect(Object.keys(made.body).sort()).toEqual(['createdAt', 'zoneId']);
    // A retry with the same id returns the same zone and adds nothing.
    const again = await b.call('PUT', `/v1/me/radar/private-zones/${zoneId}`, {
      token: user.token,
      body: north(0),
    });
    expect(again.body.zoneId).toBe(zoneId);
    expect(
      (await b.call('GET', '/v1/me/radar/private-zones', { token: user.token })).body.items,
    ).toHaveLength(1);
    // Only keyed hashes are stored: 9 of them, no readable cell id or coordinate.
    const [row] = await b.infra
      .admin`SELECT cell_hashes, key_id FROM radar.private_zones WHERE id = ${zoneId}`;
    expect(row?.cell_hashes).toHaveLength(9);
    const columns = await b.infra.admin`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'radar' AND table_name = 'private_zones' ORDER BY column_name`;
    expect(columns.map((c) => c.column_name)).toEqual([
      'cell_hashes',
      'created_at',
      'id',
      'key_id',
      'user_id',
    ]);
    // Inside the zone and in its neighbours: hidden, and not in the live set.
    for (const [dLat, dLng] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [1, 1],
    ]) {
      await pause(1_100);
      const res = await ping(user, {
        lat: HOME.lat + /** @type {number} */ (dLat) * CELL,
        lng: HOME.lng + /** @type {number} */ (dLng) * CELL * 1.02,
        accuracyM: 20,
      });
      expect(res.body.state).toBe('hidden');
      expect(await around(HOME)).not.toContain(user.id);
    }
    // Two cells away: visible again.
    await pause(1_100);
    expect((await ping(user, north(3))).body.state).toBe('visible');
    expect(await around(north(3))).toContain(user.id);
    // Marking a place while standing there hides the person at once.
    const other = b.app.platform.newId();
    await b.call('PUT', `/v1/me/radar/private-zones/${other}`, {
      token: user.token,
      body: north(3),
    });
    expect(await around(north(3))).not.toContain(user.id);
    expect((await b.call('GET', '/v1/radar/session', { token: user.token })).body.state).toBe(
      'hidden',
    );
    // The zone limit (3 here), then deleting frees a slot.
    await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
      token: user.token,
      body: north(20),
    });
    const over = await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
      token: user.token,
      body: north(40),
    });
    expect(over.status).toBe(409);
    expect(
      (await b.call('DELETE', `/v1/me/radar/private-zones/${zoneId}`, { token: user.token })).body,
    ).toEqual({ removed: true });
    expect(
      (await b.call('DELETE', `/v1/me/radar/private-zones/${zoneId}`, { token: user.token })).body,
    ).toEqual({ removed: false });
    const settings = await b.call('GET', '/v1/me/radar-settings', { token: user.token });
    expect(settings.body).toMatchObject({
      privateZones: 2,
      privateZonesMax: 3,
      zonesNeedRefresh: false,
    });
  }, 180_000);

  it('choosing "nobody" ends the session and the person leaves the live set at once', async () => {
    const user = await radarUser();
    await start(user);
    await ping(user, north(0));
    expect(await around(HOME)).toContain(user.id);
    await b.call('PUT', '/v1/me/radar-settings', {
      token: user.token,
      body: { visibility: 'nobody' },
    });
    expect(await around(HOME)).not.toContain(user.id);
    expect(await sessionKey(user.id)).toBe(0);
  }, 120_000);

  describe('events end the session at once (through the inbox)', () => {
    it('user.radar_consent_withdrawn.v1: out of every result, session gone, settings and zones deleted', async () => {
      const user = await radarUser();
      await start(user);
      await ping(user, north(0));
      await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
        token: user.token,
        body: north(30),
      });
      expect(await around(HOME)).toContain(user.id);
      const withdrawn = await b.call('DELETE', '/v1/me/consents/radar', { token: user.token });
      expect(withdrawn.body).toEqual({ radarConsent: false });
      await eventually(async () => ((await around(HOME)).includes(user.id) ? null : true), WAIT_MS);
      expect(await sessionKey(user.id)).toBe(0);
      await eventually(
        async () =>
          (await b.infra.admin`SELECT 1 FROM radar.settings WHERE user_id = ${user.id}`).length ===
          0
            ? true
            : null,
        WAIT_MS,
      );
      expect(
        await b.infra.admin`SELECT 1 FROM radar.private_zones WHERE user_id = ${user.id}`,
      ).toHaveLength(0);
      // Ending again (a redelivery) is harmless.
      await live.end(user.id);
      // Radar needs a new consent now.
      expect((await start(user)).body.error.code).toBe('CONSENT_REQUIRED');
    }, 120_000);

    it('feature.restricted.v1: out of every result; FEATURE_RESTRICTED tells the user nothing but "not available"', async () => {
      const user = await radarUser();
      await start(user);
      await ping(user, north(0));
      expect(await around(HOME)).toContain(user.id);
      const restricted = await b.call('POST', '/v1/admin/restrictions', {
        token: admin,
        body: { userId: user.publicId, feature: 'radar', reason: REASON },
      });
      expect(restricted.status).toBe(201);
      await eventually(async () => ((await around(HOME)).includes(user.id) ? null : true), WAIT_MS);
      expect(await sessionKey(user.id)).toBe(0);
      // Phase 29: the durable Radar ON is cleared too, so the phone's next position is refused.
      const [row] = await b.infra
        .admin`SELECT enabled_at FROM radar.settings WHERE user_id = ${user.id}`;
      expect(row.enabled_at).toBeNull();
      // Every radar route a restricted user can use answers the same generic way.
      for (const response of [await start(user), await ping(user, north(0))]) {
        expect(response.status).toBe(403);
        expect(response.body.error.code).toBe('FEATURE_RESTRICTED');
        const text = JSON.stringify(response.body);
        // Never the reason, the source, thresholds, counts or anomaly type.
        expect(text).not.toContain('SENTINEL');
        expect(text).not.toMatch(
          /reporter|report|anomal|speed|threshold|auto|admin|seven|three|\b\d+ (people|days|hours)/i,
        );
        expect(Object.keys(response.body.error).sort()).toEqual(
          Object.keys(response.body.error)
            .filter((k) => ['code', 'message', 'requestId', 'details'].includes(k))
            .sort(),
        );
        expect(response.body.error.message).toBe(
          'This feature is not available for your account right now. If you think this is a mistake, contact support.',
        );
        expect(response.body.error.details).toBeUndefined();
      }
      // A moderator can lift it; the person can then start again.
      const id = restricted.body.restrictionId;
      expect(
        (await b.call('POST', `/v1/admin/restrictions/${id}/lift`, { token: mod, body: {} }))
          .status,
      ).toBe(200);
      expect((await start(user)).status).toBe(200);
      await b.call('DELETE', '/v1/radar/session', { token: user.token });
    }, 120_000);

    it('user.banned.v1: out of every result', async () => {
      const user = await radarUser();
      await start(user);
      await ping(user, north(0));
      expect(await around(HOME)).toContain(user.id);
      const ban = await b.call('POST', '/v1/admin/bans', {
        token: admin,
        body: { userId: user.publicId, reason: 'test' },
      });
      expect(ban.status).toBe(201);
      await eventually(async () => ((await around(HOME)).includes(user.id) ? null : true), WAIT_MS);
      expect(await sessionKey(user.id)).toBe(0);
    }, 120_000);

    it('user.deleted.v1: out of every result; settings and zones erased', async () => {
      const user = await radarUser();
      await start(user);
      await ping(user, north(0));
      await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
        token: user.token,
        body: north(30),
      });
      expect(await around(HOME)).toContain(user.id);
      expect((await b.call('DELETE', '/v1/me', { token: user.token })).status).toBe(202);
      await eventually(async () => ((await around(HOME)).includes(user.id) ? null : true), WAIT_MS);
      expect(await sessionKey(user.id)).toBe(0);
      await eventually(
        async () =>
          (await b.infra.admin`SELECT 1 FROM radar.settings WHERE user_id = ${user.id}`).length ===
            0 &&
          (await b.infra.admin`SELECT 1 FROM radar.private_zones WHERE user_id = ${user.id}`)
            .length === 0
            ? true
            : null,
        WAIT_MS,
      );
    }, 120_000);
  });

  it('expiry: a session past its end is not found even before the sweeper runs; the sweeper then removes it; every key has a TTL or is swept', async () => {
    const user = await radarUser();
    await start(user);
    await ping(user, north(0));
    expect(await around(HOME)).toContain(user.id);
    // End the session "now" without touching the sets (what the clock does).
    await redis.zadd(`radar:exp:${CLUSTER}`, Date.now() - 1000, user.id);
    expect(await around(HOME)).not.toContain(user.id);
    expect(await redis.zscore(`radar:geo:${CLUSTER}`, user.id)).not.toBeNull();
    expect(await live.sweep()).toBeGreaterThanOrEqual(1);
    expect(await redis.zscore(`radar:geo:${CLUSTER}`, user.id)).toBeNull();
    expect(await redis.zscore(`radar:exp:${CLUSTER}`, user.id)).toBeNull();
    // Every radar key is either a swept set or expires.
    const live2 = await radarUser();
    await start(live2);
    await ping(live2, north(0));
    for (const key of await redis.keys('radar:*')) {
      if (key.startsWith('radar:geo:') || key.startsWith('radar:exp:') || key === 'radar:clusters')
        continue;
      expect(await redis.pttl(key), key).toBeGreaterThan(0);
    }
  }, 120_000);

  it('the flag is the kill switch: with radar.v1 stored off, every route says FEATURE_DISABLED', async () => {
    const user = await radarUser();
    await b.infra.admin`INSERT INTO platform.feature_flags (key, enabled) VALUES ('radar.v1', false)
      ON CONFLICT (key) DO UPDATE SET enabled = false`;
    await redis.del('platform:flags');
    try {
      expect((await start(user)).body.error.code).toBe('FEATURE_DISABLED');
      expect((await ping(user, north(0))).body.error.code).toBe('FEATURE_DISABLED');
      expect(
        (await b.call('GET', '/v1/me/radar-settings', { token: user.token })).body.error.code,
      ).toBe('FEATURE_DISABLED');
      const config = await b.call('GET', '/v1/config', { token: user.token });
      expect(config.body.flags['radar.v1']).toBe(false);
    } finally {
      await b.infra.admin`DELETE FROM platform.feature_flags WHERE key = 'radar.v1'`;
      await redis.del('platform:flags');
    }
    const config = await b.call('GET', '/v1/config', { token: user.token });
    expect(config.body.flags['radar.v1']).toBe(true);
  }, 120_000);

  it('sentinel scan: a raw position is in no response, log, Redis key, Postgres row, event or error report', async () => {
    const user = await radarUser();
    await start(user);
    const responses = [
      await ping(user, { ...SENTINEL, accuracyM: 20 }),
      // A bad request that carries the same digits: the error must not echo them.
      await ping(user, { lat: 91.12345678, lng: 77.87654321, accuracyM: 20 }),
      await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
        token: user.token,
        body: { ...SENTINEL, accuracyM: 20 },
      }),
      await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
        token: user.token,
        body: { ...SENTINEL, accuracyM: 5000 },
      }),
    ];
    const needles = ['12.3456', '77.8765', '91.1234'];
    const hits = (/** @type {string} */ text, /** @type {string} */ where) => {
      for (const needle of needles)
        expect(text.includes(needle), `${where} has ${needle}`).toBe(false);
    };
    for (const response of responses) hits(JSON.stringify(response.body), 'a response');
    // Logs (debug level, every line of the run so far).
    hits(logLines.join('\n'), 'the logs');
    const sentinelCell = encodeCell(SENTINEL.lat, SENTINEL.lng);
    expect(logLines.join('\n')).not.toContain(sentinelCell);
    // Redis: every key and value.
    let redisText = '';
    for (const key of await redis.keys('*')) {
      const type = await redis.type(key);
      /** @type {any} */
      const value =
        type === 'string'
          ? await redis.get(key)
          : type === 'zset'
            ? await /** @type {any} */ (redis).zrange(key, 0, -1, 'WITHSCORES')
            : type === 'set'
              ? await redis.smembers(key)
              : type === 'hash'
                ? await redis.hgetall(key)
                : type === 'list'
                  ? await redis.lrange(key, 0, -1)
                  : null;
      redisText += `${key} ${JSON.stringify(value)}\n`;
    }
    hits(redisText, 'Redis');
    // Postgres: the radar tables, the event tables and the audit log.
    let pgText = '';
    for (const table of [
      'radar.settings',
      'radar.private_zones',
      'platform.outbox',
      'platform.inbox',
      'admin.audit_log',
      'identity.consents',
    ]) {
      const rows = await b.infra.admin.unsafe(`SELECT t::text AS row FROM ${table} t`);
      pgText += rows.map((r) => r.row).join('\n');
    }
    hits(pgText, 'Postgres');
    // The error reporter scrubs bodies and any position-named key.
    const { scrubErrorEvent } = await import('../../../src/platform/observability.js');
    const scrubbed = JSON.stringify(
      scrubErrorEvent({
        request: { data: SENTINEL, query_string: 'lat=12.3456', cookies: { a: 'b' } },
        extra: { lat: SENTINEL.lat, nested: [{ lng: SENTINEL.lng, ok: 1 }], cell: sentinelCell },
      }),
    );
    hits(scrubbed, 'a Sentry event');
    expect(scrubbed).not.toContain(sentinelCell);
    expect(scrubbed).toContain('"ok":1');
  }, 120_000);
});
