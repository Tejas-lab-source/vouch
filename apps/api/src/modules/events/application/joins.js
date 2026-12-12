// @ts-check
import { eventJoinApproved, ServiceError } from '@vouch/contracts';
import { addressWindow, inWindow } from '../domain/rules.js';
import { AAD } from './common.js';

const DAY_MS = 86_400_000;

/**
 * Joining, attendees, the waitlist and the private-address reveal (Phase 23, ADRs 0107, 0108).
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./events.js').makeEvents>} events
 */
export function makeJoins(deps, common, events) {
  const {
    useCase,
    uow,
    read,
    safety,
    profiles,
    pii,
    rateLimiter,
    metrics,
    clock,
    newId,
    settings,
  } = deps;
  const { gate, canSee } = common;

  /** An event the viewer may act on, or NOT_FOUND. @param {any} user @param {string} eventId */
  async function visibleEvent(user, eventId) {
    const event = await read((/** @type {any} */ s) => s.events.find(eventId));
    if (!event) throw new ServiceError('NOT_FOUND');
    const join = await read(
      async (/** @type {any} */ s) => (await s.joins.find(eventId, user.id))?.status ?? null,
    );
    if (!(await canSee(user, event, { join }))) throw new ServiceError('NOT_FOUND');
    return { event, join };
  }

  /** The host's own event, or NOT_FOUND. @param {any} user @param {string} eventId */
  async function ownEvent(user, eventId) {
    const event = await read((/** @type {any} */ s) => s.events.find(eventId));
    if (!event || event.hostId !== user.id) throw new ServiceError('NOT_FOUND');
    return event;
  }

  /**
   * Moves waitlisted people up while there is room (ADR 0108): into `approved` at public,
   * low-risk events, back into `requested` (the host decides) everywhere else.
   * @param {{ stores: any, emit: any }} scope @param {any} event @param {Date} at
   * @returns {Promise<string[]>} the people who were approved
   */
  async function promote({ stores, emit }, event, at) {
    const promoted = [];
    let approved = await stores.joins.countApproved(event.id);
    while (approved < event.capacity) {
      const next = await stores.joins.firstWaitlisted(event.id);
      if (!next) break;
      if (event.venueType === 'public' && event.tier === 'low') {
        await stores.joins.setStatus(event.id, next.userId, 'approved', at);
        await emit(eventJoinApproved, {
          eventId: event.id,
          userId: next.userId,
          hostId: event.hostId,
          at: at.toISOString(),
        });
        promoted.push(next.userId);
        approved += 1;
      } else {
        await stores.joins.setStatus(event.id, next.userId, 'requested', at);
      }
    }
    return promoted;
  }

  const request = useCase(
    'events.requestJoin',
    /** @param {{ eventId: string, acceptedSafetyTips?: boolean, hideMe?: boolean }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      // Phase 24 (owner decision D6): browsing events is open to everyone signed in; joining
      // needs an active profile. Fails closed.
      if (!(await Promise.resolve(profiles.isActive?.(user.id)).catch(() => false))) {
        throw new ServiceError('PROFILE_INCOMPLETE');
      }
      const { event, join: before } = await visibleEvent(user, input.eventId);
      if (event.hostId === user.id) throw new ServiceError('FORBIDDEN');
      if (event.status !== 'live' || event.endsAt <= clock.now())
        throw new ServiceError('NOT_FOUND');
      if (before && ['requested', 'approved', 'waitlisted'].includes(before)) {
        return { join: /** @type {any} */ (before) };
      }
      if (before === 'declined' || before === 'removed') throw new ServiceError('FORBIDDEN');
      if (event.tier !== 'low' && !input.acceptedSafetyTips) {
        throw new ServiceError('CONSENT_REQUIRED', { message: 'Read the safety tips first.' });
      }
      await rateLimiter.hit([
        { key: `events:join:${user.id}`, max: settings.joinPerDay, windowMs: DAY_MS },
      ]);
      const at = clock.now();
      const result = await uow.run(async ({ stores, emit }) => {
        const locked = await stores.events.findForUpdate(event.id);
        if (!locked || locked.status !== 'live') throw new ServiceError('NOT_FOUND');
        const approved = await stores.joins.countApproved(event.id);
        const full = approved >= locked.capacity;
        const status = full ? 'waitlisted' : locked.autoApprove ? 'approved' : 'requested';
        await stores.joins.upsert({
          eventId: event.id,
          userId: user.id,
          status,
          hideMe: Boolean(input.hideMe),
          safetyTipsAt: event.tier !== 'low' ? at : null,
          at,
        });
        if (status === 'approved') {
          await emit(eventJoinApproved, {
            eventId: event.id,
            userId: user.id,
            hostId: event.hostId,
            at: at.toISOString(),
          });
        }
        return status;
      });
      metrics.count('vouch_events_join_requests_total', 'Join requests.', {
        tier: event.tier,
        outcome: result,
      });
      // One batched push per event per hour, whatever the number of requests.
      if (result !== 'approved') {
        await events.notify(
          event.hostId,
          'join_request',
          event.id,
          `${event.id}:${Math.floor(at.getTime() / 3_600_000)}`,
        );
      }
      return { join: /** @type {any} */ (result) };
    },
  );

  const cancel = useCase(
    'events.cancelJoin',
    /** @param {{ eventId: string }} input */
    async ({ eventId }, ctx) => {
      const user = await gate(ctx);
      const event = await read((/** @type {any} */ s) => s.events.find(eventId));
      if (!event) throw new ServiceError('NOT_FOUND');
      const at = clock.now();
      const promoted = await uow.run(async ({ stores, emit }) => {
        const locked = await stores.events.findForUpdate(eventId);
        const join = await stores.joins.findForUpdate(eventId, user.id);
        if (!locked || !join || !['requested', 'approved', 'waitlisted'].includes(join.status))
          throw new ServiceError('NOT_FOUND');
        await stores.joins.setStatus(eventId, user.id, 'cancelled', at);
        return locked.status === 'live' ? promote({ stores, emit }, locked, at) : [];
      });
      await events.notifyAll(promoted, 'join_decided', eventId, `${eventId}:promo`);
      return { ok: /** @type {const} */ (true) };
    },
  );

  const setHide = useCase(
    'events.setAttendance',
    /** @param {{ eventId: string, hideMe: boolean }} input */
    async ({ eventId, hideMe }, ctx) => {
      const user = await gate(ctx);
      const join = await read((/** @type {any} */ s) => s.joins.find(eventId, user.id));
      if (!join) throw new ServiceError('NOT_FOUND');
      await uow.run(({ stores }) => stores.joins.setHide(eventId, user.id, hideMe));
      return { hideMe };
    },
  );

  const listRequests = useCase(
    'events.listRequests',
    /** @param {{ eventId: string, status: string, cursor?: string, limit: number }} q */
    async (q, ctx) => {
      const user = await gate(ctx);
      const event = await ownEvent(user, q.eventId);
      const { decodeCursor, encodeCursor } = await import('./common.js');
      const after = decodeCursor(q.cursor);
      const rows = await read((/** @type {any} */ s) =>
        s.joins.list({
          eventId: event.id,
          status: q.status,
          afterRequested: after ? new Date(after.r) : undefined,
          afterUser: after?.u,
          limit: q.limit + 1,
        }),
      );
      const page = rows.slice(0, q.limit);
      const ids = page.map((/** @type {any} */ r) => r.userId);
      const [pub, cards, noShows] = await Promise.all([
        common.publicIds(ids),
        profiles.getCardsFor(user.id, ids),
        read((/** @type {any} */ s) => s.joins.noShowsFor(user.id, ids)),
      ]);
      const cardOf = new Map(cards.map((/** @type {any} */ c) => [c.userId, c]));
      const items = page.map((/** @type {any} */ r) => {
        const publicId = pub.get(r.userId) ?? '';
        return {
          userId: publicId,
          status: r.status,
          requestedAt: r.requestedAt.toISOString(),
          card: cardOf.get(publicId) ?? null,
          noShows: noShows.get(r.userId) ?? 0,
        };
      });
      const last = page.at(-1);
      return {
        items,
        nextCursor:
          rows.length > q.limit && last
            ? encodeCursor({ r: last.requestedAt.toISOString(), u: last.userId })
            : null,
      };
    },
  );

  const decide = useCase(
    'events.decideRequests',
    /** @param {{ eventId: string, userIds: string[], decision: 'approve' | 'decline' }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const event = await ownEvent(user, input.eventId);
      if (event.status !== 'live') throw new ServiceError('NOT_FOUND');
      const ids = await read((/** @type {any} */ s) => s.views.idsOfPublic(input.userIds));
      const at = clock.now();
      const tally = { approved: 0, declined: 0, waitlisted: 0, skipped: 0 };
      /** @type {string[]} */
      const approvedIds = [];
      /** @type {string[]} */
      const declinedIds = [];
      await uow.run(async ({ stores, emit }) => {
        const locked = await stores.events.findForUpdate(event.id);
        let approved = await stores.joins.countApproved(event.id);
        for (const publicId of input.userIds) {
          const userId = ids.get(publicId);
          const join = userId ? await stores.joins.findForUpdate(event.id, userId) : null;
          if (!userId || !join || !['requested', 'waitlisted'].includes(join.status)) {
            tally.skipped += 1;
            continue;
          }
          if (input.decision === 'decline') {
            await stores.joins.setStatus(event.id, userId, 'declined', at);
            declinedIds.push(userId);
            tally.declined += 1;
          } else if (approved >= locked.capacity) {
            if (join.status !== 'waitlisted')
              await stores.joins.setStatus(event.id, userId, 'waitlisted', at);
            tally.waitlisted += 1;
          } else {
            // A banned person is never approved.
            if ((await safety.bannedAmong([userId])).size > 0) {
              tally.skipped += 1;
              continue;
            }
            await stores.joins.setStatus(event.id, userId, 'approved', at);
            await emit(eventJoinApproved, {
              eventId: event.id,
              userId,
              hostId: event.hostId,
              at: at.toISOString(),
            });
            approvedIds.push(userId);
            approved += 1;
            tally.approved += 1;
          }
        }
      });
      await events.notifyAll(approvedIds, 'join_decided', event.id, `${event.id}:a`);
      await events.notifyAll(declinedIds, 'join_decided', event.id, `${event.id}:d`);
      return tally;
    },
  );

  const attendees = useCase(
    'events.attendees',
    /** @param {{ eventId: string }} input */
    async ({ eventId }, ctx) => {
      const user = await gate(ctx);
      const { event, join } = await visibleEvent(user, eventId);
      const isHost = event.hostId === user.id;
      const goingCount = await read((/** @type {any} */ s) => s.joins.countApproved(eventId));
      if (!isHost && join !== 'approved') return { goingCount, attendees: [] };
      const rows = await read((/** @type {any} */ s) => s.joins.approvedOf(eventId));
      const shown = rows.filter(
        (/** @type {any} */ r) => r.userId !== user.id && (isHost || !r.hideMe),
      );
      const ids = shown.map((/** @type {any} */ r) => r.userId);
      const [pub, cards] = await Promise.all([
        common.publicIds(ids),
        profiles.getCardsFor(user.id, ids),
      ]);
      const cardOf = new Map(cards.map((/** @type {any} */ c) => [c.userId, c]));
      const list = shown.flatMap((/** @type {any} */ r) => {
        const publicId = pub.get(r.userId) ?? '';
        const card = cardOf.get(publicId);
        return card ? [{ userId: publicId, card, attended: isHost ? r.attended : null }] : [];
      });
      return { goingCount, attendees: list };
    },
  );

  const mark = useCase(
    'events.markAttendance',
    /** @param {{ eventId: string, marks: { userId: string, attended: boolean }[] }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const event = await ownEvent(user, input.eventId);
      if (clock.now() < event.startsAt || !['live', 'ended'].includes(event.status))
        throw new ServiceError('CONFLICT');
      const ids = await read((/** @type {any} */ s) =>
        s.views.idsOfPublic(input.marks.map((m) => m.userId)),
      );
      const marked = await uow.run(async ({ stores }) => {
        let n = 0;
        for (const m of input.marks) {
          const userId = ids.get(m.userId);
          if (userId) n += await stores.joins.setAttended(event.id, userId, m.attended);
        }
        return n;
      });
      return { marked };
    },
  );

  const remove = useCase(
    'events.removeAttendee',
    /** @param {{ eventId: string, userId: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const event = await ownEvent(user, input.eventId);
      const ids = await read((/** @type {any} */ s) => s.views.idsOfPublic([input.userId]));
      const userId = ids.get(input.userId);
      if (!userId) throw new ServiceError('NOT_FOUND');
      const at = clock.now();
      const promoted = await uow.run(async ({ stores, emit }) => {
        const locked = await stores.events.findForUpdate(event.id);
        const join = await stores.joins.findForUpdate(event.id, userId);
        if (!join || !['requested', 'approved', 'waitlisted'].includes(join.status))
          throw new ServiceError('NOT_FOUND');
        await stores.joins.setStatus(event.id, userId, 'removed', at);
        return locked.status === 'live' ? promote({ stores, emit }, locked, at) : [];
      });
      await events.notifyAll(promoted, 'join_decided', event.id, `${event.id}:promo`);
      return { ok: /** @type {const} */ (true) };
    },
  );

  /**
   * The only route that returns a private venue's exact address (ADR 0107): the host and the
   * approved attendees, inside the window. Every success is logged (who and when, never the
   * address). Outside the window the answer says when it opens.
   */
  const address = useCase(
    'events.address',
    /** @param {{ eventId: string }} input */
    async ({ eventId }, ctx) => {
      const user = await gate(ctx);
      const event = await read((/** @type {any} */ s) => s.events.find(eventId));
      if (!event || event.venueType !== 'private') throw new ServiceError('NOT_FOUND');
      const join = await read(
        async (/** @type {any} */ s) => (await s.joins.find(eventId, user.id))?.status ?? null,
      );
      const isHost = event.hostId === user.id;
      if (!isHost && join !== 'approved') {
        // Someone who cannot see the event learns nothing; someone who can is refused plainly.
        if (!(await canSee(user, event, { join }))) throw new ServiceError('NOT_FOUND');
        throw new ServiceError('FORBIDDEN');
      }
      if (!common.tierOn(user, event.tier)) throw new ServiceError('NOT_FOUND');
      if (!['live', 'ended'].includes(event.status) || event.addressPurgedAt) {
        throw new ServiceError('ADDRESS_NOT_AVAILABLE');
      }
      const now = clock.now();
      const w = addressWindow(event, {
        revealHours: settings.addressRevealHours,
        afterHours: settings.addressAfterHours,
      });
      if (!inWindow(now, w)) {
        throw new ServiceError('ADDRESS_NOT_AVAILABLE', {
          details: now < w.opensAt ? { availableAt: w.opensAt.toISOString() } : undefined,
        });
      }
      const sealed = await read((/** @type {any} */ s) => s.events.sealedAddress(eventId));
      if (!sealed) throw new ServiceError('ADDRESS_NOT_AVAILABLE');
      await uow.run(({ stores }) =>
        stores.access.log({
          id: newId(),
          eventId,
          userId: user.id,
          role: isHost ? 'host' : 'attendee',
          at: now,
        }),
      );
      metrics.count('vouch_events_address_opens_total', 'Private addresses opened.', {
        role: isHost ? 'host' : 'attendee',
      });
      return {
        address: pii.open(sealed, AAD.address(eventId)).toString('utf8'),
        availableUntil: w.closesAt.toISOString(),
      };
    },
  );

  /** `event_address_ready` push when the window opens: text only says to open the app. */
  async function notifyAddressReady() {
    const now = clock.now();
    const from = new Date(now.getTime() + settings.addressRevealHours * 3_600_000);
    const due = await read((/** @type {any} */ s) => s.events.needAddressNotice(now, from));
    for (const id of due) {
      const people = await uow.run(async ({ stores }) => {
        const e = await stores.events.findForUpdate(id);
        if (!e || e.status !== 'live') return [];
        await stores.events.update(id, { addressNoticedAt: now });
        return [
          e.hostId,
          ...(await stores.joins.approvedOf(id)).map((/** @type {any} */ j) => j.userId),
        ];
      });
      await events.notifyAll(people, 'address_ready', id, id);
    }
    return due.length;
  }

  return {
    visibleEvent,
    promote,
    request,
    cancel,
    setHide,
    listRequests,
    decide,
    attendees,
    mark,
    remove,
    address,
    notifyAddressReady,
  };
}
