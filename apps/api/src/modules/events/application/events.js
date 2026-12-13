// @ts-check
import {
  eventApproved,
  eventCancelled,
  eventCreated,
  EVENT_LIMITS,
  ServiceError,
} from '@vouch/contracts';
import {
  addressWindow,
  costAllowed,
  hostMayHost,
  parseEmergency,
  routeEvent,
  scanForContact,
  sectionOf,
  significantChange,
} from '../domain/rules.js';
import {
  AAD,
  COVER_PENDING_NOTE,
  COVER_REJECTED_NOTE,
  decodeCursor,
  encodeCursor,
} from './common.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Creating, editing, cancelling and reading events (Phase 23, ADRs 0104 to 0109, 0112).
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 */
export function makeEvents(deps, common) {
  const { useCase, uow, read, safety, gossip, pii, rateLimiter, metrics, clock, settings } = deps;
  const { gate, canSee, cardsOf, noticeOf } = common;

  /**
   * Queues a push after commit. The text is fixed per kind and never carries an address.
   * @param {string} userId @param {string} kind @param {string} eventId @param {string} dedupe
   */
  async function notify(userId, kind, eventId, dedupe) {
    try {
      await deps.notifications.queue({
        userId,
        template: 'events.notice',
        params: { kind, eventId },
        dedupeKey: `events:${kind}:${dedupe}:${userId}`,
      });
    } catch (err) {
      deps.logger.warn({ err: /** @type {any} */ (err)?.name, kind }, 'events notification failed');
    }
  }

  /** @param {string[]} userIds @param {string} kind @param {string} eventId @param {string} dedupe */
  const notifyAll = (userIds, kind, eventId, dedupe) =>
    Promise.all(userIds.map((u) => notify(u, kind, eventId, dedupe)));

  /** The host, active and not paused or restricted. @param {string} userId */
  async function requireHost(userId) {
    const host = await read((/** @type {any} */ s) => s.hosts.find(userId));
    if (!host) throw new ServiceError('EVENT_HOST_REQUIRED');
    const restricted = await safety.restrictions.restrictedAmong([userId], 'events_host');
    if (host.pausedAt || restricted.length > 0) throw new ServiceError('FEATURE_RESTRICTED');
    return host;
  }

  /** Text checks shared by create and edit. @param {any} input */
  function scanText(input) {
    const found = scanForContact(`${input.title}\n${input.description}\n${input.rules}`);
    if (found.length > 0) {
      throw new ServiceError('EVENT_TEXT_REJECTED', {
        message: 'Remove contact details, links and payment details from the text.',
        details: { kinds: found },
      });
    }
  }

  /**
   * Blocklist and model checks (fail closed). `block` is refused, `hold` goes to an admin.
   * @param {string} collegeId @param {any} input @returns {Promise<'pass' | 'hold'>}
   */
  async function moderate(collegeId, input) {
    const outcome = await gossip.moderateText(
      collegeId,
      `${input.title}\n${input.description}\n${input.rules}`,
    );
    if (outcome === 'block') {
      throw new ServiceError('EVENT_TEXT_REJECTED', { message: 'This text is not allowed.' });
    }
    return outcome === 'pass' ? 'pass' : 'hold';
  }

  /**
   * Validates an input against the catalog and the host. Returns what the row needs.
   * @param {any} user @param {any} host @param {any} input
   */
  async function resolveInput(
    user,
    host,
    input,
    options = /** @type {{ currentCover?: string | null }} */ ({}),
  ) {
    const [category, locality] = await read(async (/** @type {any} */ s) =>
      Promise.all([s.categories.find(input.category), s.localities.find(input.localityId)]),
    );
    // A category that is missing, disabled or in a tier whose flag is off does not exist.
    if (!category?.enabled || !common.tierOn(user, category.tier))
      throw new ServiceError('NOT_FOUND');
    if (!hostMayHost({ tier: category.tier, hostType: host.hostType }))
      throw new ServiceError('FORBIDDEN');
    if (!host.categories.includes(category.key)) throw new ServiceError('FORBIDDEN');
    if (!locality?.enabled)
      throw new ServiceError('VALIDATION_FAILED', { message: 'Unknown area.' });
    if (!costAllowed({ hostType: host.hostType, tier: category.tier, costKind: input.cost.kind })) {
      throw new ServiceError('FORBIDDEN', {
        message: 'Only Verified Organisers can ask for money upfront, and only for trips.',
      });
    }
    if (input.autoApprove && !(category.tier === 'low' && input.venueType === 'public')) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: 'Auto-approve is only for low-risk events at public venues.',
      });
    }
    if (category.tier === 'private_venue' && input.venueType !== 'private') {
      throw new ServiceError('VALIDATION_FAILED', { message: 'This category is a private venue.' });
    }
    if (input.coverUploadId && input.coverUploadId !== options.currentCover) {
      await checkCoverUpload(user, input.coverUploadId);
    }
    const now = clock.now();
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (startsAt <= now || startsAt.getTime() - now.getTime() > 366 * DAY_MS) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Pick a start in the next year.' });
    }
    if (endsAt.getTime() - startsAt.getTime() > 14 * DAY_MS) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'The event is too long.' });
    }
    scanText(input);
    return { category, locality, startsAt, endsAt };
  }

  /**
   * A cover must be the host's own confirmed `event_cover` upload that was not refused.
   * @param {any} user @param {string} uploadId
   */
  async function checkCoverUpload(user, uploadId) {
    const upload = await deps.media.uploadOf(uploadId);
    if (!upload || upload.userId !== user.id || upload.purpose !== 'event_cover') {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Unknown cover image.' });
    }
    if (upload.status === 'pending' || upload.status === 'expired') {
      throw new ServiceError('UPLOAD_NOT_UPLOADED');
    }
    if (upload.status === 'rejected') {
      throw new ServiceError('VALIDATION_FAILED', { message: COVER_REJECTED_NOTE });
    }
  }

  /**
   * The cover columns and status of an event (in the writing transaction, under the cover's lock,
   * so the check's consumer and this write never miss each other). Fail closed: until the photo
   * check has passed, an event that would be live or queued waits in `pending_moderation`
   * (`afterCover` says where it goes next); a live event being edited keeps its status but shows
   * no cover until the new one passes.
   * @param {any} stores @param {string | null} uploadId @param {'live' | 'pending_approval'} intended
   * @param {string | null} note @param {{ keepLive?: boolean }} [options]
   */
  async function coverState(stores, uploadId, intended, note, options = {}) {
    if (!uploadId) {
      return {
        coverUploadId: null,
        coverKey400: null,
        coverKey1080: null,
        coverMeta: null,
        afterCover: null,
        status: intended,
        reviewNote: note,
      };
    }
    await stores.covers.lock(uploadId);
    const check = await stores.covers.find(uploadId);
    if (check?.status === 'rejected') {
      throw new ServiceError('VALIDATION_FAILED', { message: COVER_REJECTED_NOTE });
    }
    if (check?.status === 'approved') {
      return {
        coverUploadId: uploadId,
        coverKey400: check.key400,
        coverKey1080: check.key1080,
        coverMeta: check.meta ?? null,
        afterCover: null,
        status: intended,
        reviewNote: note,
      };
    }
    const keepLive = Boolean(options.keepLive) && intended === 'live';
    return {
      coverUploadId: uploadId,
      coverKey400: null,
      coverKey1080: null,
      coverMeta: null,
      afterCover: keepLive ? null : intended,
      status: keepLive ? 'live' : 'pending_moderation',
      reviewNote: note ?? (keepLive ? null : COVER_PENDING_NOTE),
    };
  }

  /** Forgets a cover upload no event uses any more (best effort). @param {string} uploadId @param {string} userId */
  async function releaseCover(uploadId, userId) {
    try {
      const used = await read((/** @type {any} */ s) => s.events.coverInUse(uploadId));
      if (used) return;
      await deps.media.releaseUpload(uploadId, userId);
      await uow.run(({ stores }) => stores.covers.forget([uploadId]));
    } catch (err) {
      deps.logger.warn({ err: /** @type {any} */ (err)?.name }, 'event cover release failed');
    }
  }

  /** @param {any} input @param {string} id */
  const addressFields = (input, id) =>
    input.venueType === 'public'
      ? { publicAddress: input.address, addressSealed: null }
      : { publicAddress: null, addressSealed: pii.seal(input.address, AAD.address(id)) };

  /** The detail view for a viewer. @param {any} viewer @param {any} event */
  async function detailOf(viewer, event) {
    const [card] = await cardsOf(viewer, [event]);
    const [facts, rated] = await read(async (/** @type {any} */ s) =>
      Promise.all([s.hosts.ratingFacts(event.hostId), s.ratings.exists(event.id, viewer.id)]),
    );
    const host = await read((/** @type {any} */ s) => s.hosts.find(event.hostId));
    const hostName = event.clubId ? '' : await hostNameOf(viewer.id, event.hostId);
    const pub = await common.publicIds([event.hostId]);
    const isHost = event.hostId === viewer.id;
    const joined = card.join === 'approved';
    const window = addressWindow(event, {
      revealHours: settings.addressRevealHours,
      afterHours: settings.addressAfterHours,
    });
    const now = clock.now();
    const ratingEnds = new Date(event.endsAt.getTime() + settings.ratingDays * DAY_MS);
    return {
      ...card,
      description: event.description,
      rules: event.rules,
      venueType: event.venueType,
      address: event.venueType === 'public' ? event.publicAddress : null,
      addressAvailableAt:
        event.venueType === 'private' && (isHost || joined) && !event.addressPurgedAt
          ? window.opensAt.toISOString()
          : null,
      audience: event.audience,
      autoApprove: event.autoApprove,
      // Phase 26 (owner): a club event names the club, never the student host (staff see it).
      host: event.clubId
        ? null
        : {
            userId: pub.get(event.hostId) ?? '',
            name: hostName,
            badge: host?.hostType ?? 'student_host',
            ratingAverage:
              facts.ratingAverage === null ? null : Math.round(facts.ratingAverage * 10) / 10,
            eventsHosted: facts.hosted,
          },
      paymentNotice: noticeOf(event.costKind),
      safetyTips: event.tier !== 'low',
      emergency: parseEmergency(settings.emergencyNumbers),
      canRate: joined && !rated && event.endsAt <= now && now <= ratingEnds && !isHost,
      rated,
      reviewNote: isHost ? (event.reviewNote ?? null) : null,
    };
  }

  /** First name of the host, as the viewer may see it. @param {string} viewerId @param {string} hostId */
  async function hostNameOf(viewerId, hostId) {
    const [card] = await deps.profiles.getCardsFor(viewerId, [hostId]);
    if (card?.name) return String(card.name).split(' ')[0];
    const names = await deps.profiles.namesOf([hostId]);
    return String(names[0]?.name ?? 'Host').split(' ')[0];
  }

  const create = useCase(
    'events.create',
    /**
     * `clubId` is set only by the clubs module (`createForClub`), after it checked that the
     * host is an admin or editor of that club; the public route cannot send it.
     * @param {{ eventId: string, event: any, clubId?: string }} input
     */
    async (input, ctx) => {
      const user = await gate(ctx);
      const host = await requireHost(user.id);
      const existing = await read((/** @type {any} */ s) => s.events.find(input.eventId));
      if (existing) {
        if (existing.hostId !== user.id || (existing.clubId ?? null) !== (input.clubId ?? null)) {
          throw new ServiceError('CONFLICT');
        }
        return detailOf(user, existing);
      }
      await rateLimiter.hit([
        { key: `events:create:${user.id}`, max: settings.createPerDay, windowMs: DAY_MS },
      ]);
      const e = input.event;
      const { category, locality, startsAt, endsAt } = await resolveInput(user, host, e);
      const verdict = await moderate(user.collegeId, e);
      const decided = await read((/** @type {any} */ s) => s.hosts.decidedCount(user.id));
      const route = routeEvent({
        tier: category.tier,
        hostType: host.hostType,
        eventsDecided: decided,
        probationEvents: settings.probationEvents,
        flags: user.flags,
      });
      if (route === 'unavailable') throw new ServiceError('NOT_FOUND');
      const intended = route === 'auto_live' && verdict === 'pass' ? 'live' : 'pending_approval';
      const now = clock.now();
      const row = {
        id: input.eventId,
        hostId: user.id,
        collegeId: user.collegeId,
        campusId: /** @type {any} */ (user).campusId ?? null,
        category: category.key,
        tier: category.tier,
        title: e.title,
        description: e.description,
        rules: e.rules,
        startsAt,
        endsAt,
        venueType: e.venueType,
        localityId: locality.id,
        area: locality.name,
        city: locality.city,
        ...addressFields(e, input.eventId),
        capacity: e.capacity,
        costKind: e.cost.kind,
        costAmount: e.cost.amountInr,
        alcohol: e.alcohol,
        minAge: e.minAge,
        womenOnly: e.womenOnly,
        audience: e.audience,
        autoApprove: e.autoApprove,
        clubId: input.clubId ?? null,
        createdAt: now,
      };
      const live = await uow.run(async ({ stores, emit }) => {
        const cover = await coverState(
          stores,
          e.coverUploadId ?? null,
          intended,
          verdict === 'hold' ? 'Held for a text check.' : null,
        );
        const isLive = cover.status === 'live';
        await stores.events.insert({ ...row, ...cover, approvedBy: isLive ? 'auto' : null });
        await emit(eventCreated, {
          eventId: row.id,
          hostId: user.id,
          tier: row.tier,
          category: row.category,
          startsAt: startsAt.toISOString(),
          createdAt: now.toISOString(),
        });
        if (isLive) {
          await emit(eventApproved, {
            eventId: row.id,
            hostId: user.id,
            tier: row.tier,
            by: 'auto',
            at: now.toISOString(),
          });
        }
        return isLive;
      });
      metrics.count('vouch_events_created_total', 'Events created.', {
        tier: row.tier,
        outcome: live ? 'live' : 'pending',
      });
      const created = await read((/** @type {any} */ s) => s.events.find(row.id));
      return detailOf(user, created);
    },
    { idempotent: false },
  );

  const update = useCase(
    'events.update',
    /**
     * `v1`: the v1 route, whose shape always names a host, so a club event is NOT_FOUND there.
     * @param {{ eventId: string, event: any, v1?: boolean }} input
     */
    async (input, ctx) => {
      const user = await gate(ctx);
      const host = await requireHost(user.id);
      const before = await read((/** @type {any} */ s) => s.events.find(input.eventId));
      if (!before || before.hostId !== user.id) throw new ServiceError('NOT_FOUND');
      if (input.v1 && before.clubId) throw new ServiceError('NOT_FOUND');
      if (
        !['live', 'pending_approval', 'changes_requested', 'pending_moderation'].includes(
          before.status,
        ) ||
        before.endsAt <= clock.now()
      ) {
        throw new ServiceError('EVENT_NOT_EDITABLE');
      }
      const e = input.event;
      if (e.category !== before.category) {
        throw new ServiceError('VALIDATION_FAILED', { message: 'The category cannot change.' });
      }
      const { category, locality, startsAt, endsAt } = await resolveInput(user, host, e, {
        currentCover: before.coverUploadId,
      });
      const verdict = await moderate(user.collegeId, e);
      const approved = await read((/** @type {any} */ s) => s.joins.countApproved(before.id));
      if (e.capacity < approved) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'The capacity is lower than the people already approved.',
        });
      }
      const after = {
        startsAt,
        endsAt,
        venueType: e.venueType,
        localityId: locality.id,
        costKind: e.cost.kind,
        costAmount: e.cost.amountInr,
      };
      const big = significantChange(before, after);
      const decided = await read((/** @type {any} */ s) => s.hosts.decidedCount(user.id));
      const route = routeEvent({
        tier: category.tier,
        hostType: host.hostType,
        eventsDecided: decided,
        probationEvents: settings.probationEvents,
        flags: user.flags,
      });
      // Edits re-run moderation. A low-risk event past probation stays live on a clean pass;
      // anything else (a hold, a high-risk tier, a probation host) goes back to an admin.
      const wasLive =
        before.status === 'live' ||
        (before.status === 'pending_moderation' && before.afterCover === 'live');
      const stayLive = route === 'auto_live' && verdict === 'pass' && wasLive;
      const now = clock.now();
      // Left out on an edit: the current cover stays.
      const coverId =
        e.coverUploadId === undefined ? (before.coverUploadId ?? null) : e.coverUploadId;
      const notifyIds = await uow.run(async ({ stores }) => {
        const cover = await coverState(
          stores,
          coverId,
          stayLive ? 'live' : 'pending_approval',
          verdict === 'hold' ? 'Held for a text check.' : null,
          { keepLive: before.status === 'live' },
        );
        await stores.events.update(before.id, {
          title: e.title,
          description: e.description,
          rules: e.rules,
          startsAt,
          endsAt,
          venueType: e.venueType,
          localityId: locality.id,
          area: locality.name,
          city: locality.city,
          ...addressFields(e, before.id),
          capacity: e.capacity,
          costKind: e.cost.kind,
          costAmount: e.cost.amountInr,
          alcohol: e.alcohol,
          minAge: e.minAge,
          womenOnly: e.womenOnly,
          audience: e.audience,
          autoApprove: e.autoApprove,
          ...cover,
          approvedBy: cover.status === 'live' ? before.approvedBy : null,
          addressPurgedAt: null,
          updatedAt: now,
        });
        return big && before.status === 'live'
          ? (await stores.joins.approvedOf(before.id)).map((/** @type {any} */ j) => j.userId)
          : [];
      });
      if (before.coverUploadId && before.coverUploadId !== coverId) {
        await releaseCover(before.coverUploadId, user.id);
      }
      await notifyAll(notifyIds, 'event_changed', before.id, `${before.id}:${now.getTime()}`);
      const fresh = await read((/** @type {any} */ s) => s.events.find(before.id));
      return detailOf(user, fresh);
    },
  );

  /**
   * Cancels an event (host, restriction, account deletion, admin) and tells the people who asked.
   * @param {string} eventId @param {'host' | 'restricted' | 'account_deleted' | 'admin'} reason
   * @param {{ trail?: any, reasonText?: string }} [options]
   */
  async function cancelInternal(eventId, reason, options = {}) {
    const now = clock.now();
    const people = await uow.run(async ({ stores, emit }) => {
      const event = await stores.events.findForUpdate(eventId);
      if (!event || ['cancelled', 'rejected', 'archived'].includes(event.status)) return null;
      await stores.events.update(eventId, {
        status: 'cancelled',
        cancelledReason: reason,
        reviewNote: options.reasonText ?? event.reviewNote,
        updatedAt: now,
      });
      await emit(eventCancelled, {
        eventId,
        hostId: event.hostId,
        reason,
        at: now.toISOString(),
      });
      if (options.trail) {
        const { recordAudit } = await import('../../../platform/uow.js');
        await recordAudit(emit, options.trail, {
          action: 'event.cancel',
          targetType: 'event',
          targetId: eventId,
          details: { reason },
        });
      }
      const rows = [
        ...(await stores.joins.list({ eventId, status: 'approved', limit: 1000 })),
        ...(await stores.joins.list({ eventId, status: 'requested', limit: 1000 })),
        ...(await stores.joins.list({ eventId, status: 'waitlisted', limit: 1000 })),
      ];
      return rows.map((/** @type {any} */ j) => j.userId);
    });
    if (people) await notifyAll(people, 'event_cancelled', eventId, eventId);
    return Boolean(people);
  }

  const cancel = useCase(
    'events.cancel',
    /** @param {{ eventId: string }} input */
    async ({ eventId }, ctx) => {
      const user = await gate(ctx);
      const event = await read((/** @type {any} */ s) => s.events.find(eventId));
      if (!event || event.hostId !== user.id) throw new ServiceError('NOT_FOUND');
      await cancelInternal(eventId, 'host');
      return { ok: /** @type {const} */ (true) };
    },
  );

  const get = useCase(
    'events.get',
    /**
     * `v1`: the v1 route, whose shape always names a host, so a club event is NOT_FOUND there.
     * @param {{ eventId: string, v1?: boolean }} input
     */
    async ({ eventId, v1 }, ctx) => {
      const user = await gate(ctx);
      const event = await read((/** @type {any} */ s) => s.events.find(eventId));
      if (!event || (v1 && event.clubId)) throw new ServiceError('NOT_FOUND');
      const join = await read(
        async (/** @type {any} */ s) => (await s.joins.find(eventId, user.id))?.status ?? null,
      );
      if (!(await canSee(user, event, { join }))) throw new ServiceError('NOT_FOUND');
      return detailOf(user, event);
    },
  );

  /** The day window of a section or a date, in UTC days. @param {any} q */
  function windowOf(q) {
    if (q.date) {
      const from = new Date(`${q.date}T00:00:00Z`);
      return { from, to: new Date(from.getTime() + DAY_MS) };
    }
    return { from: undefined, to: undefined };
  }

  const list = useCase(
    'events.list',
    /** @param {any} q */
    async (q, ctx) => {
      const user = await gate(ctx);
      const now = clock.now();
      const woman = await common.isWoman(user.id);
      const cityOf = await read((/** @type {any} */ s) => s.views.cityOfCollege([user.collegeId]));
      const city = q.localityId ? undefined : (q.city ?? cityOf.get(user.collegeId) ?? undefined);
      const { from, to } = windowOf(q);
      const limit = q.limit ?? 20;
      const after = decodeCursor(q.cursor);
      const out = [];
      let cursor = after ? { startsAt: new Date(after.s), id: after.i } : undefined;
      let more = false;
      for (let round = 0; round < 3 && out.length < limit; round += 1) {
        const rows = await read((/** @type {any} */ s) =>
          s.events.listLive({
            now,
            tiers: common.tiersOn(user),
            collegeId: user.collegeId,
            city,
            localityId: q.localityId,
            category: q.category,
            cost: q.cost,
            womenOk: woman,
            myCollegeOnly: Boolean(q.myCollegeOnly || q.myCampusOnly),
            // Phase 26: the College Hub's campus view (no campus yet: the whole college).
            campusId: q.myCampusOnly ? (/** @type {any} */ (user).campusId ?? null) : null,
            from,
            to,
            limit: limit * 2,
            after: cursor,
          }),
        );
        if (rows.length === 0) break;
        const hostIds = [...new Set(rows.map((/** @type {any} */ r) => r.hostId))];
        const [blocked, banned] = await Promise.all([
          safety.blockPolicy.blockedAmong(user.id, hostIds),
          safety.bannedAmong(hostIds),
        ]);
        const hidden = new Set([...blocked, ...banned]);
        for (const r of rows) {
          cursor = { startsAt: r.startsAt, id: r.id };
          if (hidden.has(r.hostId)) continue;
          if (q.section && sectionOf(r.startsAt, now) !== q.section) continue;
          if (out.length < limit) out.push(r);
          else {
            more = true;
            break;
          }
        }
        if (more || rows.length < limit * 2) break;
      }
      const items = await cardsOf(user, out);
      const last = out.at(-1);
      const nextCursor =
        more || (last && out.length === limit)
          ? encodeCursor({ s: last.startsAt.toISOString(), i: last.id })
          : null;
      return { items, nextCursor };
    },
  );

  /**
   * Phase 26: the events of one club for its page, upcoming or past. The clubs module checks
   * that the club page is readable; each event still goes through `canSee`.
   */
  const clubEvents = useCase(
    'events.clubEvents',
    /** @param {{ clubId: string, when: 'upcoming' | 'past', cursor?: string, limit?: number }} q */
    async (q, ctx) => {
      const user = await gate(ctx);
      const now = clock.now();
      const limit = q.limit ?? 20;
      const after = decodeCursor(q.cursor);
      const rows = await read((/** @type {any} */ s) =>
        s.events.listOfClub({
          clubId: q.clubId,
          now,
          past: q.when === 'past',
          tiers: common.tiersOn(user),
          limit: limit + 1,
          after: after ? { startsAt: new Date(after.s), id: after.i } : undefined,
        }),
      );
      const page = rows.slice(0, limit);
      const shown = [];
      for (const r of page) if (await canSee(user, r, { join: null })) shown.push(r);
      const last = page.at(-1);
      return {
        items: await cardsOf(user, shown),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({ s: last.startsAt.toISOString(), i: last.id })
            : null,
      };
    },
  );

  const mine = useCase(
    'events.mine',
    /** @param {{ role: 'hosting' | 'going' | 'requested' | 'past', cursor?: string, limit: number }} q */
    async (q, ctx) => {
      const user = await gate(ctx);
      const after = decodeCursor(q.cursor);
      const rows = await read((/** @type {any} */ s) =>
        s.events.listMine({
          userId: user.id,
          role: q.role,
          now: clock.now(),
          afterStarts: after ? new Date(after.s) : undefined,
          afterId: after?.i,
          limit: q.limit + 1,
        }),
      );
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return {
        items: await cardsOf(user, page),
        nextCursor:
          rows.length > q.limit && last
            ? encodeCursor({ s: last.startsAt.toISOString(), i: last.id })
            : null,
      };
    },
  );

  return {
    notify,
    notifyAll,
    requireHost,
    detailOf,
    cancelInternal,
    create,
    update,
    cancel,
    get,
    list,
    mine,
    clubEvents,
    limits: EVENT_LIMITS,
  };
}
