// @ts-check
import { eventVisible } from '../domain/visibility.js';
import { EVENT_PAYMENT_NOTICE, ServiceError } from '@vouch/contracts';
import { flagOfTier, tierAvailable } from '../domain/rules.js';

export const GENDER_WOMAN = 0;

/** AADs bind each sealed value to its row (ADR 0107). */
export const AAD = Object.freeze({
  address: (/** @type {string} */ eventId) => `events.address:${eventId}`,
  contact: (/** @type {string} */ id) => `events.application.contact:${id}`,
  registration: (/** @type {string} */ id) => `events.application.registration:${id}`,
  trusted: (/** @type {string} */ userId) => `events.trusted_contact:${userId}`,
  document: (/** @type {string} */ id) => `events.application.document:${id}`,
});

/** What a host sees while an event waits for its cover check, and after a cover is refused. */
export const COVER_PENDING_NOTE = 'Waiting for the cover image check.';
export const COVER_REJECTED_NOTE = 'The cover image was not accepted. Choose another one.';

/** base64url JSON cursor. */
export const encodeCursor = (/** @type {unknown} */ value) =>
  /** @type {any} */ (Buffer.from(JSON.stringify(value), 'utf8').toString('base64url'));

/** @param {string | undefined} cursor @returns {any} */
export function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ServiceError('VALIDATION_FAILED', { message: 'Bad cursor.' });
  }
}

/**
 * Shared helpers of the events module (Phase 23): the gate, visibility and card building.
 * @param {import('../ports.js').EventsDeps} deps
 */
export function makeCommon(deps) {
  const { identity, profiles, safety, flags, read, clock, settings, media } = deps;

  /** @param {{ id: string, publicId: string, collegeId: string }} user */
  const subjectOf = (user) => ({
    userId: user.id,
    publicId: user.publicId,
    collegeId: user.collegeId,
  });

  /** @param {{ id: string, publicId: string, collegeId: string }} user */
  async function flagsFor(user) {
    const subject = subjectOf(user);
    const [v1, privateVenues, trips] = await Promise.all([
      flags.isEnabledOr('events.v1', subject, settings.enabled),
      flags.isEnabledOr('events.private_venues', subject, settings.privateVenuesEnabled),
      flags.isEnabledOr('events.trips', subject, settings.tripsEnabled),
    ]);
    return { v1: Boolean(v1), privateVenues: Boolean(privateVenues), trips: Boolean(trips) };
  }

  /**
   * The signed-in user, active, with Events on for them. FEATURE_DISABLED otherwise.
   * @param {any} ctx
   */
  async function gate(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const f = await flagsFor(user);
    if (!f.v1) throw new ServiceError('FEATURE_DISABLED');
    return /** @type {{ id: string, publicId: string, collegeId: string, createdAt: Date, flags: { v1: boolean, privateVenues: boolean, trips: boolean } }} */ ({
      ...user,
      flags: f,
    });
  }

  /** @param {string} userId */
  async function isWoman(userId) {
    const [card] = await profiles.getCardsFor(userId, [userId]);
    return card?.gender === GENDER_WOMAN;
  }

  /** @param {Awaited<ReturnType<typeof gate>>} user @param {string} tier */
  const tierOn = (user, tier) =>
    tierAvailable(/** @type {any} */ (tier), /** @type {any} */ (user).flags);

  /**
   * Whether the viewer may see this event at all (ADR 0108). Hosts and approved attendees always
   * see their own; everyone else needs a live event, an open tier, the right college and the
   * right gender for a women-only event, and no block or ban with the host.
   * @param {any} viewer @param {any} event @param {{ join?: string | null, woman?: boolean }} [facts]
   */
  async function canSee(viewer, event, facts = {}) {
    const rule = {
      isHost: event.hostId === viewer.id,
      tierOn: tierOn(viewer, event.tier),
      join: facts.join ?? null,
      status: event.status,
      audience: event.audience,
      sameCollege: event.collegeId === viewer.collegeId,
      womenOnly: Boolean(event.womenOnly),
      blocked: false,
      hostBanned: false,
    };
    // The shared policy decides; the lookups run only when the answer depends on them, in the
    // policy's order (a refusal on the event itself needs no block or ban query).
    if (!eventVisible({ ...rule, woman: true })) return false;
    if (rule.isHost || rule.join === 'approved') return true;
    const woman = rule.womenOnly ? (facts.woman ?? (await isWoman(viewer.id))) : false;
    if (rule.womenOnly && !woman) return false;
    const [blocked, banned] = await Promise.all([
      safety.blockPolicy.blockedAmong(viewer.id, [event.hostId]),
      safety.bannedAmong([event.hostId]),
    ]);
    return eventVisible({ ...rule, woman, blocked: blocked.size > 0, hostBanned: banned.size > 0 });
  }

  /** @param {string[]} userIds */
  const publicIds = (userIds) => read((/** @type {any} */ s) => s.views.publicIdsOf(userIds));

  /**
   * Cards for a viewer. `facts` are batched: counts, the viewer's requests, host types, emojis.
   * @param {any} viewer @param {any[]} events
   */
  async function cardsOf(viewer, events) {
    if (events.length === 0) return [];
    const ids = events.map((e) => e.id);
    const [cats, counts, mine, hosts] = await read(async (/** @type {any} */ s) =>
      Promise.all([
        s.categories.list(),
        s.joins.countsFor(ids),
        s.joins.statusesOf(viewer.id, ids),
        Promise.all([...new Set(events.map((e) => e.hostId))].map((h) => s.hosts.find(h))),
      ]),
    );
    const emoji = new Map(cats.map((/** @type {any} */ c) => [c.key, c.emoji]));
    const hostType = new Map(
      hosts.filter(Boolean).map((/** @type {any} */ h) => [h.userId, h.hostType]),
    );
    return events.map((e) => {
      const going = counts.get(e.id) ?? 0;
      const isMine = e.hostId === viewer.id;
      return {
        eventId: e.id,
        title: e.title,
        category: e.category,
        emoji: emoji.get(e.category) ?? '🎉',
        tier: e.tier,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        area: e.area,
        city: e.city,
        cost: { kind: e.costKind, amountInr: e.costAmount ?? null },
        womenOnly: e.womenOnly,
        alcohol: e.alcohol,
        minAge: e.minAge ?? null,
        badge: hostType.get(e.hostId) ?? 'student_host',
        goingCount: going,
        capacity: e.capacity,
        full: going >= e.capacity,
        coverUrl: e.coverKey400 && media?.photoUrl ? media.photoUrl(e.coverKey400) : null,
        // Phase 25 (ADR 0127): both sizes, with size and colour for the placeholder.
        cover:
          e.coverKey400 && e.coverKey1080 && media?.photoUrl
            ? {
                w400: media.photoUrl(e.coverKey400),
                w1080: media.photoUrl(e.coverKey1080),
                ...(e.coverMeta?.width && e.coverMeta?.height
                  ? {
                      width: e.coverMeta.width,
                      height: e.coverMeta.height,
                      color: e.coverMeta.color,
                    }
                  : {}),
              }
            : null,
        // Phase 25: who may see it (the lock icon on college-only events).
        audience: e.audience,
        mine: isMine,
        join: mine.get(e.id) ?? null,
        clubEvent: false,
        // Phase 26: the club that hosts it (its page shows the club, never the student host).
        ...(e.clubId ? { clubId: e.clubId } : {}),
        ...(isMine ? { status: e.status } : {}),
      };
    });
  }

  /** The payment notice of an event, or null for a free one. @param {string} costKind */
  const noticeOf = (costKind) => (costKind === 'free' ? null : EVENT_PAYMENT_NOTICE);

  /** Tiers a viewer may see. @param {any} viewer */
  const tiersOn = (viewer) =>
    /** @type {const} */ (['low', 'private_venue', 'trip']).filter((t) => tierOn(viewer, t));

  return {
    subjectOf,
    flagsFor,
    gate,
    isWoman,
    tierOn,
    tiersOn,
    canSee,
    publicIds,
    cardsOf,
    noticeOf,
    flagOfTier,
    now: () => clock.now(),
  };
}
