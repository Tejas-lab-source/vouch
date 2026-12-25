// @ts-check
import { radarAllows } from '../domain/visibility.js';
import { recordAudit } from '../../../platform/uow.js';
import { radarAnomaly, ServiceError } from '@vouch/contracts';
import {
  BAND_EDGES_M,
  bandOf,
  cellCentre,
  displace,
  distanceM,
  encodeCell,
  isoWeek,
} from '../domain/cell.js';
import { applyCrowdRule, speedMps } from '../domain/crowd.js';

/** Visibilities that put a person on Radar (`nobody` and "not chosen yet" do not). */
const VISIBLE = new Set(['matches_only', 'all_students']);
const HOUR_MS = 3_600_000;

/**
 * @typedef {object} RadarSettings
 * @property {boolean} enabled  RADAR_ENABLED (the default of the `radar.v1` flag)
 * @property {number} sessionMinutes  RADAR_SESSION_MINUTES
 * @property {number} sessionMaxMinutes  RADAR_SESSION_MAX_MINUTES
 * @property {number} pingMinSeconds  RADAR_PING_MIN_SECONDS
 * @property {number} presenceTtlSeconds  RADAR_PRESENCE_TTL_SECONDS (Phase 29)
 * @property {number} activeNowSeconds  RADAR_ACTIVE_NOW_SECONDS (Phase 29)
 * @property {number} onMaxHours  RADAR_ON_MAX_HOURS (Phase 29)
 * @property {number} maxAccuracyM  RADAR_MAX_ACCURACY_M
 * @property {number} zonesMax  RADAR_ZONES_MAX
 * @property {number} crowdMin  RADAR_CROWD_MIN
 * @property {number} nearbyPerMinute  RADAR_NEARBY_PER_MINUTE
 * @property {number} wavesPerHour  RADAR_WAVES_PER_HOUR
 * @property {number} wavesPerDay  RADAR_WAVES_PER_DAY
 * @property {number} maxCellsPerHour  RADAR_MAX_CELLS_PER_HOUR
 * @property {number} maxCellsPerDay  RADAR_MAX_CELLS_PER_DAY
 * @property {number} mapMinPeople  RADAR_MAP_MIN_PEOPLE (Phase 29)
 * @property {number} mapRefreshSeconds  RADAR_MAP_REFRESH_SECONDS (Phase 29)
 * @property {number} offsetM  RADAR_OFFSET_M
 * @property {number} maxSpeedMps  RADAR_MAX_SPEED_MPS
 * @property {number} anomalyRestrictCount  RADAR_ANOMALY_RESTRICT_COUNT
 * @property {number} zoneKeyId  RADAR_ZONE_KEY_ID
 * @property {string | undefined} zoneSecret  RADAR_ZONE_SECRET
 * @property {string | undefined} angleSecret  RADAR_ANGLE_SECRET
 * @property {string} consentVersion
 */

/**
 * Snaps a raw position to its grid cell, or null when its accuracy is too low. The ONLY place
 * the raw numbers are read: callers keep the cell and drop the position (ADR 0064).
 * @param {{ lat: number, lng: number, accuracyM: number }} position @param {number} maxAccuracyM
 */
const snap = (position, maxAccuracyM) =>
  position.accuracyM > maxAccuracyM ? null : encodeCell(position.lat, position.lng);

/**
 * Vouch Radar, backend part 1 (Phase 18, ADRs 0064, 0065, 0067, 0068, 0070): the session, the
 * position, the person's settings and private zones, and the events that end a session.
 * @param {import('../ports.js').RadarDeps} deps
 */
export function makeRadar(deps) {
  const { useCase, uow, read, live, identity, safety, flags, clock, newId, settings } = deps;
  const { discovery, profiles, matching } = deps;
  const { metrics, rateLimiter, storesFor, crypto } = deps;

  /** Whether the keyed parts can work (production without the secrets turns Radar off). */
  const ready = () => Boolean(settings.zoneSecret && settings.angleSecret);
  const presenceTtlMs = settings.presenceTtlSeconds * 1000;
  const activeNowMs = settings.activeNowSeconds * 1000;
  const onMaxMs = settings.onMaxHours * HOUR_MS;

  /**
   * Radar ON (Phase 29, ADR 0132): the durable choice and when it ends by itself. `on` is false
   * once the ceiling has passed, even before anything cleared `enabled_at`.
   * @param {{ visibility: string | null, enabledAt: Date | null } | null} row
   */
  function onOf(row) {
    const until = row?.enabledAt ? row.enabledAt.getTime() + onMaxMs : null;
    return { until, on: until !== null && until > clock.now().getTime() };
  }

  /** @param {string} userId */
  const settingsRow = (userId) => read((/** @type {any} */ stores) => stores.settings.find(userId));

  /**
   * Radar OFF, durable first (so a position arriving later is refused), then out of Redis at
   * once: the GEO member, the expiry entry, the session record and the cached result.
   * @param {string} userId
   */
  async function turnOff(userId) {
    await uow.run(({ stores }) => stores.settings.disable(userId, clock.now()));
    await live.end(userId);
  }

  /**
   * The signed-in user, active, with Radar on for them. FEATURE_DISABLED otherwise.
   * @param {any} ctx
   */
  async function gate(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const on = await flags.isEnabledOr(
      'radar.v1',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.enabled,
    );
    if (!on || !ready()) throw new ServiceError('FEATURE_DISABLED');
    return /** @type {{ id: string }} */ (user);
  }

  /**
   * A restricted user gets the generic FEATURE_RESTRICTED and nothing else: no reason, no
   * counts, no source (owner decision). Any live session ends first.
   * @param {string} userId
   */
  async function refuseIfRestricted(userId) {
    const restricted = await safety.restrictions.restrictedAmong([userId], 'radar');
    if (restricted.length === 0) return;
    await turnOff(userId);
    throw new ServiceError('FEATURE_RESTRICTED');
  }

  /** @param {string} userId */
  async function consentGiven(userId) {
    return identity.radarConsentOf(userId);
  }

  /**
   * Phase 29: what a client may know about its own Radar: on or off, when it switches itself off,
   * and whether it is on the map right now (one generic word when it is not).
   * @param {string} userId
   */
  async function presenceView(userId) {
    const [session, row] = await Promise.all([live.session(userId), settingsRow(userId)]);
    const { on, until } = onOf(row);
    /** @type {'waiting' | 'visible' | 'hidden' | null} */
    let state = null;
    if (on) {
      // A freeze (the movement limit) is never revealed: the person is told what they would be
      // told anyway (ADR 0071). Only a private place answers `hidden`.
      if (session?.hidden) state = 'hidden';
      else state = session?.cell ? 'visible' : 'waiting';
    }
    return {
      on,
      live: state,
      enabledUntil: on && until !== null ? new Date(until).toISOString() : null,
      visibility: row?.visibility ?? null,
    };
  }

  /**
   * The Phase 18 session shape, kept for older clients: a session is now Radar ON, and `endsAt`
   * is when Radar switches itself off.
   * @param {string} userId
   */
  async function sessionView(userId) {
    const view = await presenceView(userId);
    return {
      state: view.on ? (view.live === 'hidden' ? 'hidden' : 'visible') : 'off',
      endsAt: view.enabledUntil,
      visibility: view.visibility,
    };
  }

  /**
   * Turns Radar on, or renews it (Phase 29, ADR 0132). Nobody sees the person until a position
   * arrives. Every rule of Phase 18 applies: the consent, an explicit visibility, no restriction.
   * @param {{ id: string }} user
   */
  async function turnOn(user) {
    await refuseIfRestricted(user.id);
    if (!(await consentGiven(user.id))) throw new ServiceError('CONSENT_REQUIRED');
    const [row, cluster] = await Promise.all([
      settingsRow(user.id),
      read((/** @type {any} */ stores) => stores.clusterOf(user.id)),
    ]);
    // No default: the person must have chosen, explicitly, who can see them (owner decision).
    if (!row?.visibility || !VISIBLE.has(row.visibility)) {
      throw new ServiceError('RADAR_VISIBILITY_REQUIRED');
    }
    if (!cluster) {
      throw new ServiceError('FORBIDDEN', {
        message: 'Finish setting up your profile to use Radar.',
      });
    }
    const at = clock.now();
    const until = at.getTime() + onMaxMs;
    await uow.run(({ stores }) => stores.settings.enable(user.id, at));
    const session = await live.session(user.id);
    if (session) {
      // A renewal moves only the ceiling; presence still follows the last position.
      await live.renew(user.id, { ...session, until });
    } else {
      await live.start(user.id, {
        sessionId: newId(),
        cluster,
        cell: null,
        endsAt: Math.min(at.getTime() + presenceTtlMs, until),
        until,
        pingedAt: null,
        hidden: false,
      });
      metrics.count('vouch_radar_sessions_total', 'Radar turned on.', {}, 1);
    }
  }

  const getPresence = useCase('radar.getPresence', async (_input, ctx) => {
    const user = await gate(ctx);
    return presenceView(user.id);
  });

  const enablePresence = useCase('radar.enablePresence', async (_input, ctx) => {
    const user = await gate(ctx);
    await turnOn(user);
    return presenceView(user.id);
  });

  const disablePresence = useCase('radar.disablePresence', async (_input, ctx) => {
    const user = await gate(ctx);
    await turnOff(user.id);
    return presenceView(user.id);
  });

  const getSession = useCase('radar.getSession', async (_input, ctx) => {
    const user = await gate(ctx);
    return sessionView(user.id);
  });

  /** Phase 18 route, now Radar ON (the requested length is ignored: ADR 0132). */
  const startSession = useCase('radar.startSession', async (_input, ctx) => {
    const user = await gate(ctx);
    await turnOn(user);
    return sessionView(user.id);
  });

  const stopSession = useCase('radar.stopSession', async (_input, ctx) => {
    const user = await gate(ctx);
    await turnOff(user.id);
    return sessionView(user.id);
  });

  /**
   * A discarded implausible ping (ADR 0071): counted for 24 hours. At the limit the module emits
   * `radar.anomaly.v1` (no position in it); safety restricts Radar and queues it for review.
   * The person is told nothing: the ping is answered like any other.
   * @param {string} userId @param {number} now
   */
  async function noteAnomaly(userId, now) {
    const count = await live.noteAnomaly(userId, 24 * HOUR_MS);
    metrics.count(
      'vouch_radar_anomalies_total',
      'Radar positions discarded as implausible.',
      {},
      1,
    );
    if (count >= settings.anomalyRestrictCount) {
      await uow.run(({ emit }) =>
        emit(radarAnomaly, {
          userId,
          kind: 'speed',
          count,
          windowHours: 24,
          at: new Date(now).toISOString(),
        }),
      );
    }
  }

  const sendPosition = useCase(
    'radar.sendPosition',
    /** @param {{ lat: number, lng: number, accuracyM: number }} input */
    async (input, ctx) => {
      // Snap first: after this line the raw position is never read again.
      const cell = snap(input, settings.maxAccuracyM);
      const accuracyM = Math.round(input.accuracyM);
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      // Radar ON is the durable choice (ADR 0132): off, past its ceiling or without a visibility
      // that shows the person, every position is refused, which stops the phone's background task.
      const row = await settingsRow(user.id);
      const { on, until } = onOf(row);
      if (!on || !row?.visibility || !VISIBLE.has(row.visibility)) {
        if (row?.enabledAt) await turnOff(user.id);
        else await live.end(user.id);
        throw new ServiceError('RADAR_NOT_ACTIVE');
      }
      /** @param {string} result */
      const count = (result) =>
        metrics.count('vouch_radar_pings_total', 'Radar positions received.', { result }, 1);
      if (cell === null) {
        count('low_accuracy');
        throw new ServiceError('RADAR_ACCURACY_TOO_LOW');
      }
      // The phone went quiet for longer than the presence lasts: Radar is still on, so the person
      // comes back with this position (a new session id, so angles are not linkable across gaps).
      const session =
        (await live.session(user.id)) ??
        (await (async () => {
          const cluster = await read((/** @type {any} */ stores) => stores.clusterOf(user.id));
          if (!cluster) throw new ServiceError('RADAR_NOT_ACTIVE');
          const fresh = {
            sessionId: newId(),
            cluster,
            cell: null,
            endsAt: Math.min(clock.now().getTime() + presenceTtlMs, /** @type {number} */ (until)),
            until: /** @type {number} */ (until),
            pingedAt: null,
            hidden: false,
          };
          await live.start(user.id, fresh);
          return fresh;
        })());
      session.until = /** @type {number} */ (until);
      // A position sent too soon after the last is ignored; the answer is the current state.
      if (!(await live.gate(user.id, settings.pingMinSeconds * 1000))) {
        count('too_soon');
        return sessionView(user.id);
      }
      // Frozen (a Phase 18 freeze still running out): positions are ignored until it ends, and the
      // answer is the same as any other (the person is not told why).
      if ((await live.frozenFor(user.id)) > 0) {
        count('frozen');
        return sessionView(user.id);
      }
      const zones = await read((/** @type {any} */ stores) => stores.zones.list(user.id));
      const now = clock.now().getTime();
      // Every accepted position keeps the person present for the TTL, never past Radar's ceiling.
      session.endsAt = Math.min(now + presenceTtlMs, /** @type {number} */ (until));
      // A private place: out of the GEO index at once, and NO cell (this one or the last) is kept
      // in the session or counted (owner decision, ADR 0068).
      if (zones.some((/** @type {any} */ z) => crypto.inZone(cell, z.cellHashes))) {
        await live.hide(user.id, { ...session, pingedAt: now });
        count('hidden');
        return sessionView(user.id);
      }
      // Speed between two accepted pings (ADR 0071): above the limit the ping is discarded and
      // the previous position stays.
      if (session.cell && session.pingedAt) {
        const metres = distanceM(cellCentre(session.cell), cellCentre(cell));
        const speed = speedMps(
          metres,
          session.accuracyM ?? 0,
          accuracyM,
          (now - session.pingedAt) / 1000,
        );
        if (speed > settings.maxSpeedMps) {
          count('discarded');
          await noteAnomaly(user.id, now);
          return sessionView(user.id);
        }
      }
      // Phase 29 (ADR 0134): no limit on the places a person is SEEN at (walking across campus is
      // normal and a moving target gives nothing away); the distinct-place limits apply to the
      // places a person searches from (`vantageOf`).
      await live.place(user.id, { ...session, cell, accuracyM, pingedAt: now });
      count('accepted');
      return sessionView(user.id);
    },
  );

  // --- Nearby -------------------------------------------------------------------------------

  /** Whether a person with this visibility lets the other see them (ADR 0067, shared policy). */
  const allows = radarAllows;

  /**
   * Who is around the viewer at their last accepted position: ids and raw bands, nothing else.
   * Kept until the viewer's next accepted position or a short time, so polling gives no extra
   * signal (owner decision). Eligibility is NOT cached: it is checked again on every call.
   * @param {string} viewerId @param {import('../adapters/redis/live.js').LiveSession} session
   * @param {string} cell  Where the viewer searches from (`vantageOf`).
   */
  async function snapshotOf(viewerId, session, cell) {
    const cached = await live.snapshot(viewerId);
    if (
      cached &&
      cached.sessionId === session.sessionId &&
      cached.pingedAt === session.pingedAt &&
      cached.cell === cell
    ) {
      return cached.items;
    }
    const here = cellCentre(cell);
    const near = await live.around(
      session.cluster,
      here,
      BAND_EDGES_M.around + settings.offsetM + 100,
      300,
    );
    const week = isoWeek(clock.now());
    const others = near.filter((m) => m.userId !== viewerId);
    const sessions = await live.sessions(others.map((m) => m.userId));
    const now = clock.now().getTime();
    /** @type {{ id: string, band: 'very_close' | 'nearby' | 'around', now: boolean }[]} */
    const items = [];
    for (const m of others) {
      // Where the person is SHOWN: their cell centre moved by a keyed offset that is the same for
      // every viewer and session (ADR 0071). Their true cell is only read back from the centre.
      const shift = crypto.offset(m.userId, encodeCell(m.lat, m.lng), week, settings.offsetM);
      const band = bandOf(distanceM(here, displace(m, shift.east, shift.north)));
      const theirs = sessions.get(m.userId);
      if (!band || !theirs) continue;
      items.push({ id: m.userId, band, now: now - (theirs.pingedAt ?? 0) < activeNowMs });
    }
    const ttl = Math.min(settings.pingMinSeconds * 1000, session.endsAt - now);
    await live.saveSnapshot(
      viewerId,
      { sessionId: session.sessionId, pingedAt: session.pingedAt, cell, items },
      Math.max(30_000, ttl),
    );
    return items;
  }

  /**
   * Phase 29 (ADR 0134): where a search is made from. The viewer's own last accepted cell, while
   * they have searched from fewer distinct places than the hourly and daily limits (a place
   * already used in the window is always allowed); beyond them, the last place allowed, so more
   * places never give more information. Null when there is none yet.
   * @param {string} userId @param {string} cell
   */
  async function vantageOf(userId, cell) {
    const tag = crypto.cellTag(userId, cell);
    if (await live.noteSearchCell(userId, tag, settings.maxCellsPerHour, settings.maxCellsPerDay)) {
      await live.saveVantage(userId, cell);
      return cell;
    }
    metrics.count('vouch_radar_search_capped_total', 'Radar searches over a place limit.', {}, 1);
    return live.vantage(userId);
  }

  /**
   * The nearby result for a signed-in, allowed user. Everything after the rate limit: shared by
   * `getNearby` and by `wave` (which must do the same work whatever the target is).
   * @param {{ id: string }} user
   */
  async function computeNearby(user) {
    /**
     * An empty result; nobody may be liked or passed from it (ADR 0136).
     * @param {'off' | 'hidden' | 'visible'} state
     */
    const nobody = async (state) => {
      await live.saveShown(user.id, [], 0);
      return { state, cards: [] };
    };
    const session = await live.session(user.id);
    if (!session) return nobody('off');
    // Hidden (a private place): the person sees nobody either (symmetry, ADR 0067).
    if (session.hidden) return nobody('hidden');
    if (!session.cell) return nobody('visible');
    const mine = await read((/** @type {any} */ stores) => stores.settings.find(user.id));
    if (!mine?.visibility || !VISIBLE.has(mine.visibility)) {
      await live.end(user.id);
      return nobody('off');
    }
    const from = await vantageOf(user.id, session.cell);
    if (!from) return nobody('visible');
    const items = await snapshotOf(user.id, session, from);
    const ids = items.map((i) => i.id);
    if (ids.length === 0) return nobody('visible');

    // Read-time eligibility, every call (events may lag). Each rule is applied to the other
    // person as it would be applied to the viewer.
    const [theirSessions, restricted, visibilities, matches] = await Promise.all([
      live.sessions(ids),
      safety.restrictions.restrictedAmong(ids, 'radar'),
      read((/** @type {any} */ stores) => stores.settings.visibilityOf(ids)),
      read((/** @type {any} */ stores) => stores.matchesAmong(user.id, ids)),
    ]);
    const blocked = new Set(restricted);
    const present = ids.filter((id) => {
      const theirs = theirSessions.get(id);
      const matched = matches.has(id);
      return (
        theirs &&
        !theirs.hidden &&
        !theirs.frozen &&
        theirs.cell &&
        theirs.cluster === session.cluster &&
        !blocked.has(id) &&
        allows(mine.visibility, matched) &&
        allows(visibilities.get(id), matched)
      );
    });
    const passed = await discovery.eligibleAmong(user.id, present, {
      seenExempt: new Set(present.filter((id) => matches.has(id))),
    });
    const cards = await profiles.getCardsFor(user.id, [...passed.keys()]);
    const byPublic = new Map(cards.map((/** @type {any} */ c) => [c.userId, c]));
    const eligible = items
      .filter((i) => passed.has(i.id) && byPublic.has(passed.get(i.id)))
      .map((i) => ({ ...i, card: byPublic.get(/** @type {string} */ (passed.get(i.id))) }));

    // The crowd rule counts only people eligible for THIS viewer; the counts never leave here.
    const ranked = applyCrowdRule(eligible, settings.crowdMin)
      .map((p) => ({ p, key: crypto.cardKey(user.id, p.id, session.sessionId) }))
      // Stable pseudo-random order from the same HMAC as the angle: never by distance.
      .sort((a, b) => a.key.order - b.key.order || (a.p.id < b.p.id ? -1 : 1));
    // Phase 29 (ADR 0136): only the people this search showed (not already matched) may be
    // liked or passed next.
    await live.saveShown(
      user.id,
      ranked.filter(({ p }) => !matches.has(p.id)).map(({ p }) => p.id),
      settings.presenceTtlSeconds * 1000,
    );
    const shown = ranked.map(({ p, key }) => ({
      card: p.card,
      band: p.band,
      angle: key.angle,
      activity: p.now ? 'now' : 'recently',
      relation: matches.has(p.id) ? 'matched' : 'none',
      matchId: matches.get(p.id) ?? null,
    }));
    metrics.count('vouch_radar_nearby_total', 'Radar lists served.', {}, 1);
    return { state: 'visible', cards: shown };
  }

  const getNearby = useCase('radar.getNearby', async (_input, ctx) => {
    const user = await gate(ctx);
    await refuseIfRestricted(user.id);
    await rateLimiter.hit([
      { key: `radar:nearby:${user.id}`, max: settings.nearbyPerMinute, windowMs: 60_000 },
    ]);
    return computeNearby(user);
  });

  /**
   * Phase 29 (ADR 0134): Start Searching. Separate from being visible, and only while visible
   * (no invisible browsing): Radar on, a visibility that shows the person, a live position.
   */
  const search = useCase('radar.search', async (_input, ctx) => {
    const user = await gate(ctx);
    await refuseIfRestricted(user.id);
    const row = await settingsRow(user.id);
    if (!onOf(row).on || !row?.visibility || !VISIBLE.has(row.visibility)) {
      throw new ServiceError('RADAR_NOT_ACTIVE');
    }
    await rateLimiter.hit([
      { key: `radar:nearby:${user.id}`, max: settings.nearbyPerMinute, windowMs: 60_000 },
    ]);
    const session = await live.session(user.id);
    if (!session || (!session.cell && !session.hidden)) return { state: 'waiting', cards: [] };
    const result = await computeNearby(user);
    metrics.count('vouch_radar_searches_total', 'Radar searches.', {}, 1);
    return {
      state: /** @type {'waiting' | 'visible' | 'hidden'} */ (
        result.state === 'off' ? 'waiting' : result.state
      ),
      cards: result.cards,
    };
  });

  // --- Campus map (Phase 29, ADR 0135) -------------------------------------------------------

  /** At this many people or more an area is `very_busy` (ADR 0135). */
  const VERY_BUSY = 15;
  /** @param {number} n */
  const levelOf = (n) => {
    if (n < settings.mapMinPeople) return null;
    return n >= VERY_BUSY ? 'very_busy' : 'busy';
  };

  /**
   * How busy each staff-named area of the viewer's campus is. The same answer for everyone on
   * the campus until it expires, so refreshing or comparing viewers tells nothing about anyone;
   * counts never leave this function.
   */
  const getMap = useCase('radar.getMap', async (_input, ctx) => {
    const user = await gate(ctx);
    await refuseIfRestricted(user.id);
    if (!(await consentGiven(user.id))) throw new ServiceError('CONSENT_REQUIRED');
    const cluster = await read((/** @type {any} */ stores) => stores.clusterOf(user.id));
    if (!cluster) {
      throw new ServiceError('FORBIDDEN', {
        message: 'Finish setting up your profile to use Radar.',
      });
    }
    const cached = await live.map(cluster);
    if (cached) return cached;
    const [areas, present] = await Promise.all([
      read((/** @type {any} */ stores) => stores.areas.list(cluster)),
      live.present(cluster),
    ]);
    const restricted = new Set(
      await safety.restrictions.restrictedAmong(
        present.map((p) => p.userId),
        'radar',
      ),
    );
    const counted = present.filter((p) => !restricted.has(p.userId));
    const value = {
      areas: areas.map((/** @type {any} */ a) => ({
        id: a.id,
        name: a.name,
        cells: a.cells,
        activity: levelOf(
          counted.filter((p) => a.cells.some((/** @type {string} */ c) => p.cell.startsWith(c)))
            .length,
        ),
      })),
      refreshedAt: clock.now().toISOString(),
    };
    await live.saveMap(cluster, value, settings.mapRefreshSeconds * 1000);
    return value;
  });

  /** @param {any} row */
  const areaView = (row) => ({
    id: row.id,
    clusterId: row.clusterId,
    name: row.name,
    cells: row.cells,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

  /**
   * Staff management of campus areas, called by the admin module (which checks the role); every
   * change is audited in its own transaction (ADR 0025).
   */
  const areasAdmin = {
    /** @param {{ clusterId?: string }} input */
    list: async ({ clusterId }) => ({
      items: (await read((/** @type {any} */ stores) => stores.areas.list(clusterId ?? null))).map(
        areaView,
      ),
    }),
    /** @param {{ id: string, clusterId: string, name: string, cells: string[], trail: any }} input */
    save: async (input) =>
      uow.run(async ({ stores, emit }) => {
        const existing = await stores.areas.find(input.id);
        if (existing && existing.clusterId !== input.clusterId) {
          throw new ServiceError('CONFLICT', { message: 'An area cannot move to another campus.' });
        }
        const row = await stores.areas.upsert({
          id: input.id,
          clusterId: input.clusterId,
          name: input.name.trim(),
          cells: [...new Set(input.cells)],
          at: clock.now(),
        });
        await recordAudit(emit, input.trail, {
          action: existing ? 'radar.area_updated' : 'radar.area_created',
          targetType: 'radar_area',
          targetId: input.id,
        });
        return areaView(row);
      }),
    /** @param {{ id: string, trail: any }} input */
    remove: async ({ id, trail }) =>
      uow.run(async ({ stores, emit }) => {
        const removed = await stores.areas.remove(id);
        if (removed) {
          await recordAudit(emit, trail, {
            action: 'radar.area_removed',
            targetType: 'radar_area',
            targetId: id,
          });
        }
        return { removed };
      }),
  };

  // --- Likes (Phase 29, ADR 0136) ------------------------------------------------------------

  /** The answer for anything that does not make a match, whatever the reason. */
  const NO_MATCH = Object.freeze({ matched: false, matchId: null });
  const SWIPES_PER_MINUTE = 60;

  /**
   * `POST /v1/radar/swipes`: Like or Pass. Counts only for someone the latest search showed, or
   * someone who liked the person on Radar and is unanswered; anything else gets the plain
   * no-match answer and writes nothing. Does not need Radar on (answering a like never does).
   */
  const swipe = useCase(
    'radar.swipe',
    /** @param {{ swipeId: string, targetId: string, direction: 'like' | 'pass' }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      await rateLimiter.hit([
        { key: `radar:swipe:${user.id}`, max: SWIPES_PER_MINUTE, windowMs: 60_000 },
      ]);
      if (!(await profiles.isActive(user.id))) throw new ServiceError('PROFILE_INCOMPLETE');
      const [target] = await identity.getUsersByPublicIds([input.targetId]);
      if (!target || target.id === user.id || target.status !== 'active') return NO_MATCH;
      const allowed =
        (await live.wasShown(user.id, target.id)) ||
        (await matching.hasPendingRadarLike(target.id, user.id));
      if (!allowed) return NO_MATCH;
      const result = await matching.radarSwipe({
        swiperId: user.id,
        targetId: target.id,
        direction: input.direction,
      });
      metrics.count(
        'vouch_radar_swipes_total',
        'Radar likes and passes that counted.',
        { direction: input.direction },
        1,
      );
      return result;
    },
    { idempotent: true },
  );

  /**
   * `GET /v1/me/radar/likes`: people who liked the person on Radar and are unanswered, newest
   * first, still eligible for the person (read-time: blocks, bans, Radar restrictions, profile
   * visibility, preferences). No time, place or distance; the cursor is sealed.
   */
  const listLikes = useCase(
    'radar.listLikes',
    /** @param {{ cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      const before = crypto.openCursor(user.id, input.cursor);
      const fetched = await matching.radarLikesIn(user.id, before, input.limit + 1);
      const rows = fetched.slice(0, input.limit);
      const ids = rows.map((/** @type {any} */ r) => r.swiperId);
      const restricted = new Set(await safety.restrictions.restrictedAmong(ids, 'radar'));
      const candidates = ids.filter((/** @type {string} */ id) => !restricted.has(id));
      const eligible = await discovery.eligibleAmong(user.id, candidates, {
        seenExempt: new Set(candidates),
      });
      const cards = await profiles.getCardsFor(user.id, [...eligible.keys()]);
      const byPublic = new Map(cards.map((/** @type {any} */ c) => [c.userId, c]));
      const items = candidates
        .filter((/** @type {string} */ id) => byPublic.has(eligible.get(id)))
        .map((/** @type {string} */ id) => ({ card: byPublic.get(eligible.get(id)) }));
      const last = rows.at(-1);
      return {
        items,
        nextCursor:
          fetched.length > input.limit && last
            ? crypto.sealCursor(user.id, { at: last.createdAt, id: last.swiperId })
            : null,
      };
    },
  );

  /** The one answer a wave ever gets. */
  const WAVE_ANSWER = Object.freeze({ ok: /** @type {const} */ (true) });
  const WAVE_WINDOW_MS = 7 * 24 * HOUR_MS;

  /**
   * `POST /v1/radar/waves` (Phase 18, Stage 4, ADR 0066). Not an oracle: the answer, the status
   * and the work are the same whether the person is eligible, off Radar, hidden, blocked,
   * unknown, already waved at or already matched. The wave counts only when the person is in the
   * waver's current nearby result (so every eligibility rule has just been applied), the waver is
   * inside their wave limits and has not waved at that person this week. Everything else is
   * dropped silently. A wave is never announced; a mutual one is an ordinary match.
   */
  const wave = useCase(
    'radar.wave',
    /** @param {{ targetId: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      // Same work for every target: the full nearby computation (its own rate limit applies, as
      // for a list), then the limits, then at most one write.
      await rateLimiter.hit([
        { key: `radar:nearby:${user.id}`, max: settings.nearbyPerMinute, windowMs: 60_000 },
      ]);
      const [nearby, withinLimits] = await Promise.all([
        computeNearby(user),
        live.takeWaveBudget(user.id, settings.wavesPerHour, settings.wavesPerDay),
      ]);
      const card = nearby.cards.find(
        (c) => c.card.userId === input.targetId && c.relation === 'none',
      );
      if (!card || !withinLimits) return WAVE_ANSWER;
      const [target] = await identity.getUsersByPublicIds([input.targetId]);
      if (!target || target.id === user.id) return WAVE_ANSWER;
      if (!(await live.claimWave(user.id, target.id, WAVE_WINDOW_MS))) return WAVE_ANSWER;
      try {
        await matching.waveLike({ swiperId: user.id, targetId: target.id });
        metrics.count('vouch_radar_waves_total', 'Radar waves that counted.', {}, 1);
      } catch (err) {
        // Never let a failure here tell the caller anything the answer does not.
        deps.logger.warn({ err }, 'radar wave failed');
      }
      return WAVE_ANSWER;
    },
    { idempotent: true },
  );

  // --- Settings ---------------------------------------------------------------------------

  /** @param {string} userId */
  async function settingsView(userId) {
    const [row, zones, consent] = await Promise.all([
      read((/** @type {any} */ stores) => stores.settings.find(userId)),
      read((/** @type {any} */ stores) => stores.zones.list(userId)),
      consentGiven(userId),
    ]);
    return {
      visibility: row?.visibility ?? null,
      consent,
      consentVersion: settings.consentVersion,
      privateZones: zones.length,
      privateZonesMax: settings.zonesMax,
      zonesNeedRefresh: zones.some((/** @type {any} */ z) => z.keyId !== settings.zoneKeyId),
      sessionMinutesDefault: settings.sessionMinutes,
      sessionMinutesMax: settings.sessionMaxMinutes,
      onMaxHours: settings.onMaxHours,
    };
  }

  const getSettings = useCase('radar.getSettings', async (_input, ctx) => {
    const user = await gate(ctx);
    return settingsView(user.id);
  });

  const putSettings = useCase(
    'radar.putSettings',
    /** @param {{ visibility: 'nobody' | 'matches_only' | 'all_students' }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await uow.run(async ({ stores }) => {
        await stores.settings.setVisibility(user.id, input.visibility, clock.now());
        // "Nobody" is "off": Radar is switched off too (ADR 0132).
        if (input.visibility === 'nobody') await stores.settings.disable(user.id, clock.now());
      });
      // ...and the person disappears at once.
      if (input.visibility === 'nobody') await live.end(user.id);
      return settingsView(user.id);
    },
  );

  // --- Private zones ----------------------------------------------------------------------

  const listZones = useCase('radar.listZones', async (_input, ctx) => {
    const user = await gate(ctx);
    const zones = await read((/** @type {any} */ stores) => stores.zones.list(user.id));
    return {
      items: zones.map((/** @type {any} */ z) => ({
        zoneId: z.id,
        createdAt: z.createdAt.toISOString(),
      })),
    };
  });

  const putZone = useCase(
    'radar.putZone',
    /** @param {{ zoneId: string, lat: number, lng: number, accuracyM: number }} input */
    async (input, ctx) => {
      // Snap first; the position is not read again.
      const zoneId = input.zoneId;
      const cell = snap(input, settings.maxAccuracyM);
      const user = await gate(ctx);
      if (!(await consentGiven(user.id))) throw new ServiceError('CONSENT_REQUIRED');
      if (cell === null) throw new ServiceError('RADAR_ACCURACY_TOO_LOW');
      await rateLimiter.hit([{ key: `radar:zone:${user.id}`, max: 20, windowMs: HOUR_MS }]);
      const hashes = crypto.zoneHashes(cell);
      const created = await uow.run(async ({ stores }) => {
        await stores.zones.lockUser(user.id);
        const existing = await stores.zones.find(user.id, zoneId);
        if (existing) return existing;
        const all = await stores.zones.list(user.id);
        if (all.length >= settings.zonesMax) {
          throw new ServiceError('CONFLICT', {
            message: `You can mark up to ${settings.zonesMax} private places.`,
          });
        }
        const at = clock.now();
        await stores.zones.insert({
          id: zoneId,
          userId: user.id,
          cellHashes: hashes,
          keyId: settings.zoneKeyId,
          at,
        });
        return { id: zoneId, createdAt: at };
      });
      // Marking a place while on Radar there hides the person at once.
      const session = await live.session(user.id);
      if (session?.cell && crypto.inZone(session.cell, hashes)) {
        await live.hide(user.id, session);
      }
      return { zoneId: created.id, createdAt: created.createdAt.toISOString() };
    },
  );

  const deleteZone = useCase(
    'radar.deleteZone',
    /** @param {{ zoneId: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const removed = await uow.run(({ stores }) => stores.zones.remove(user.id, input.zoneId));
      return { removed };
    },
  );

  // --- Events (each runs once per event through the inbox) ---------------------------------

  /** @param {{ tx: any }} context */
  const scopeOf = (context) => storesFor(context.tx);

  const consumers = {
    /**
     * `user.radar_consent_withdrawn.v1`: out of Radar at once, and the person's settings and
     * private zones are deleted (ADR 0070). Idempotent. A Redis failure throws so the event is
     * retried; the person is never left visible.
     * @param {{ userId: string }} payload @param {any} context
     */
    async onConsentWithdrawn({ userId }, context) {
      await live.end(userId);
      const stores = scopeOf(context);
      await stores.settings.erase(userId);
      await stores.zones.erase(userId);
    },
    /**
     * `feature.restricted.v1`: a Radar restriction turns Radar off at once.
     * @param {{ userId: string, feature: string }} payload @param {any} context
     */
    async onFeatureRestricted({ userId, feature }, context) {
      if (feature !== 'radar') return;
      await scopeOf(context).settings.disable(userId, clock.now());
      await live.end(userId);
    },
    /**
     * `user.banned.v1` and `user.erasure_deferred.v1`: Radar is turned off.
     * @param {{ userId: string }} payload @param {any} context
     */
    async onUserGoneQuiet({ userId }, context) {
      await scopeOf(context).settings.disable(userId, clock.now());
      await live.end(userId);
    },
    /**
     * `user.deleted.v1`: the session ends and the person's settings and zones are erased.
     * @param {{ userId: string }} payload @param {any} context
     */
    async onUserDeleted({ userId }, context) {
      await live.end(userId);
      await live.purge(userId);
      const stores = scopeOf(context);
      await stores.settings.erase(userId);
      await stores.zones.erase(userId);
    },
  };

  /**
   * The DPDP export (ADR 0070): the person's visibility choice and the number of private places.
   * No position is ever held, and the zones' keyed hashes are not personal data to hand out.
   * @param {string} userId
   */
  async function exportFor(userId) {
    const [row, zones] = await Promise.all([
      read((/** @type {any} */ stores) => stores.settings.find(userId)),
      read((/** @type {any} */ stores) => stores.zones.list(userId)),
    ]);
    return { visibility: row?.visibility ?? null, privateZones: zones.length };
  }

  /** The minute sweeper (ADR 0065). */
  async function sweep() {
    const removed = await live.sweep();
    if (removed > 0) {
      metrics.count(
        'vouch_radar_swept_total',
        'Radar members removed after their session ended.',
        {},
        removed,
      );
    }
    return { removed };
  }

  return {
    search,
    getMap,
    areasAdmin,
    getPresence,
    enablePresence,
    disablePresence,
    getSession,
    startSession,
    stopSession,
    sendPosition,
    getNearby,
    wave,
    swipe,
    listLikes,
    getSettings,
    putSettings,
    listZones,
    putZone,
    deleteZone,
    consumers,
    exportFor,
    sweep,
  };
}
