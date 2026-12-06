// @ts-check
import { ServiceError } from '@vouch/contracts';
import { encodeCell } from '../domain/cell.js';

/** Visibilities that put a person on Radar (`nobody` and "not chosen yet" do not). */
const VISIBLE = new Set(['matches_only', 'all_students']);
const HOUR_MS = 3_600_000;

/**
 * @typedef {object} RadarSettings
 * @property {boolean} enabled  RADAR_ENABLED (the default of the `radar.v1` flag)
 * @property {number} sessionMinutes  RADAR_SESSION_MINUTES
 * @property {number} sessionMaxMinutes  RADAR_SESSION_MAX_MINUTES
 * @property {number} pingMinSeconds  RADAR_PING_MIN_SECONDS
 * @property {number} maxAccuracyM  RADAR_MAX_ACCURACY_M
 * @property {number} zonesMax  RADAR_ZONES_MAX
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
  const { metrics, rateLimiter, storesFor, crypto } = deps;

  /** Whether the keyed parts can work (production without the secrets turns Radar off). */
  const ready = () => Boolean(settings.zoneSecret && settings.angleSecret);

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
    await live.end(userId);
    throw new ServiceError('FEATURE_RESTRICTED');
  }

  /** @param {string} userId */
  async function consentGiven(userId) {
    return identity.radarConsentOf(userId);
  }

  /** What a client may know about its own session. @param {string} userId */
  async function sessionView(userId) {
    const [session, row] = await Promise.all([
      live.session(userId),
      read((/** @type {any} */ stores) => stores.settings.find(userId)),
    ]);
    return {
      state: session ? (session.hidden ? 'hidden' : 'visible') : 'off',
      endsAt: session ? new Date(session.endsAt).toISOString() : null,
      visibility: row?.visibility ?? null,
    };
  }

  const getSession = useCase('radar.getSession', async (_input, ctx) => {
    const user = await gate(ctx);
    return sessionView(user.id);
  });

  const startSession = useCase(
    'radar.startSession',
    /** @param {{ minutes?: number }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      if (!(await consentGiven(user.id))) throw new ServiceError('CONSENT_REQUIRED');
      const [row, cluster] = await Promise.all([
        read((/** @type {any} */ stores) => stores.settings.find(user.id)),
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
      if (!(await live.session(user.id))) {
        const minutes = Math.min(
          input.minutes ?? settings.sessionMinutes,
          settings.sessionMaxMinutes,
        );
        const now = clock.now().getTime();
        await live.start(user.id, {
          sessionId: newId(),
          cluster,
          cell: null,
          endsAt: now + minutes * 60_000,
          pingedAt: null,
          hidden: false,
        });
        metrics.count('vouch_radar_sessions_total', 'Radar sessions started.', {}, 1);
      }
      return sessionView(user.id);
    },
  );

  const stopSession = useCase('radar.stopSession', async (_input, ctx) => {
    const user = await gate(ctx);
    await live.end(user.id);
    return sessionView(user.id);
  });

  const sendPosition = useCase(
    'radar.sendPosition',
    /** @param {{ lat: number, lng: number, accuracyM: number }} input */
    async (input, ctx) => {
      // Snap first: after this line the raw position is never read again.
      const cell = snap(input, settings.maxAccuracyM);
      const user = await gate(ctx);
      await refuseIfRestricted(user.id);
      const session = await live.session(user.id);
      if (!session) throw new ServiceError('RADAR_NOT_ACTIVE');
      if (cell === null) {
        metrics.count(
          'vouch_radar_pings_total',
          'Radar positions received.',
          { result: 'low_accuracy' },
          1,
        );
        throw new ServiceError('RADAR_ACCURACY_TOO_LOW');
      }
      const row = await read((/** @type {any} */ stores) => stores.settings.find(user.id));
      if (!row?.visibility || !VISIBLE.has(row.visibility)) {
        await live.end(user.id);
        throw new ServiceError('RADAR_NOT_ACTIVE');
      }
      // A position sent too soon after the last is ignored; the answer is the current state.
      if (!(await live.gate(user.id, settings.pingMinSeconds * 1000))) {
        metrics.count(
          'vouch_radar_pings_total',
          'Radar positions received.',
          { result: 'too_soon' },
          1,
        );
        return sessionView(user.id);
      }
      const zones = await read((/** @type {any} */ stores) => stores.zones.list(user.id));
      const now = clock.now().getTime();
      if (zones.some((/** @type {any} */ z) => crypto.inZone(cell, z.cellHashes))) {
        await live.hide(user.id, { ...session, cell, pingedAt: now });
        metrics.count(
          'vouch_radar_pings_total',
          'Radar positions received.',
          { result: 'hidden' },
          1,
        );
      } else {
        await live.place(user.id, { ...session, cell, pingedAt: now });
        metrics.count(
          'vouch_radar_pings_total',
          'Radar positions received.',
          { result: 'accepted' },
          1,
        );
      }
      return sessionView(user.id);
    },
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
      await uow.run(({ stores }) =>
        stores.settings.setVisibility(user.id, input.visibility, clock.now()),
      );
      // "Nobody" is "off": the person disappears at once.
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
     * `feature.restricted.v1`: a Radar restriction ends the session at once.
     * @param {{ userId: string, feature: string }} payload
     */
    async onFeatureRestricted({ userId, feature }) {
      if (feature === 'radar') await live.end(userId);
    },
    /**
     * `user.banned.v1` and `user.erasure_deferred.v1`: the session ends.
     * @param {{ userId: string }} payload
     */
    async onUserGoneQuiet({ userId }) {
      await live.end(userId);
    },
    /**
     * `user.deleted.v1`: the session ends and the person's settings and zones are erased.
     * @param {{ userId: string }} payload @param {any} context
     */
    async onUserDeleted({ userId }, context) {
      await live.end(userId);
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
    getSession,
    startSession,
    stopSession,
    sendPosition,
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
