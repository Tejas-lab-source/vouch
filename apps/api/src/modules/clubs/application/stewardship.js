// @ts-check
import { clubGrantEnded, clubHandoverDecided, ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import {
  categoryInput,
  followEligibility,
  memberRights,
  normaliseClubName,
} from '../domain/rules.js';

const HOUR_MS = 3_600_000;

/** @param {{ at: Date, id: string } | null} after */
const cursorOf = (after) =>
  after ? Buffer.from(`${after.at.toISOString()}|${after.id}`).toString('base64url') : null;

/** @param {string | undefined} cursor @returns {{ at: Date, id: string } | null} */
const decode = (cursor) => {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) return null;
  return { at, id: /** @type {string} */ (id) };
};

/**
 * Phase 26 (stage E): looking after a club once it is running — handing it over to one of its
 * editors (staff approve), the club's events (Phase 23 events created for it), and the staff
 * tools around clubs: unclaimed pages, campuses, the faculty check and handover decisions.
 * Claims themselves are access requests of kind `claim` (access.js).
 * @param {any} deps @param {any} common @param {any} access @param {any} pages
 */
export function makeStewardship(deps, common, access, pages) {
  const { uow, read, clock, rateLimiter, identity, events, logger } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const { v1Viewer, readable, visible, eligibility, collegesOf } = common;
  const { clubAdmin, firstNames } = pages;

  /** @param {any} ctx @param {number} max @param {string} what */
  const limit = (ctx, max, what) =>
    rateLimiter.hit([{ key: `clubs:${what}:user:${ctx.actor?.userId}`, max, windowMs: HOUR_MS }], {
      failClosed: true,
    });

  /** @param {any} h @param {Map<string, string>} names @param {string | null} memberId */
  const handoverView = (h, names, memberId) => ({
    handoverId: h.id,
    successor: { memberId: memberId ?? h.id, firstName: names.get(h.toUserId) || 'Member' },
    outgoing: h.outgoing,
    status: h.status,
    decisionReason: h.decisionReason ?? null,
    createdAt: h.createdAt.toISOString(),
  });

  /**
   * The successor may lead the club: verified, not past graduation, of its college and campus.
   * @param {string} userId @param {any} club
   */
  async function successorVerdict(userId, club) {
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') return 'not_active';
    return followEligibility({ eligibility: await eligibility(userId), user, club });
  }

  // --- handover (club admins) -----------------------------------------------------------------

  const nominateClubSuccessor = useCase(
    'clubs.nominateClubSuccessor',
    /** @param {{ id: string, memberId: string, outgoing: 'editor' | 'leave' }} input */
    async (input, ctx) => {
      await limit(ctx, 10, 'handovers');
      const { me, club, grant } = await clubAdmin(ctx, input.id);
      if (club.status !== 'active') throw new ServiceError('NOT_FOUND');
      const target = await read((/** @type {any} */ stores) => stores.grants.find(input.memberId));
      if (!target || target.clubId !== club.id || target.endedAt) {
        throw new ServiceError('NOT_FOUND');
      }
      // Owner decision (26E): the successor is already an editor of this club.
      if (target.role !== 'editor' || target.userId === me.id) {
        throw new ServiceError('CONFLICT', { message: 'Choose one of the club’s editors.' });
      }
      const verdict = await successorVerdict(target.userId, club);
      if (verdict !== 'ok') throw new ServiceError('FORBIDDEN', { details: { reason: verdict } });
      const id = deps.newId();
      const at = clock.now();
      await uow.run(async (/** @type {any} */ { stores }) => {
        await stores.clubs.findForUpdate(club.id);
        const mine = await stores.grants.find(grant.id);
        if (!mine || mine.endedAt) throw new ServiceError('FORBIDDEN');
        const inserted = await stores.handovers.insert({
          id,
          clubId: club.id,
          fromUserId: me.id,
          toUserId: target.userId,
          outgoing: input.outgoing,
          at,
        });
        if (!inserted) {
          throw new ServiceError('CONFLICT', { message: 'A handover is already waiting.' });
        }
      });
      const h = await read((/** @type {any} */ stores) => stores.handovers.find(id));
      return handoverView(h, await firstNames([target.userId]), target.id);
    },
  );

  const cancelClubHandover = useCase(
    'clubs.cancelClubHandover',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const { club } = await clubAdmin(ctx, input.id);
      const at = clock.now();
      const done = await uow.run(async (/** @type {any} */ { stores }) => {
        const h = await stores.handovers.openOf(club.id);
        if (!h) return false;
        return stores.handovers.decide(h.id, { status: 'cancelled', reason: null, by: null, at });
      });
      if (!done) throw new ServiceError('NOT_FOUND');
      return { cancelled: /** @type {const} */ (true) };
    },
  );

  // --- the club's events ----------------------------------------------------------------------

  const listClubEvents = useCase(
    'clubs.listClubEvents',
    /** @param {{ id: string, when: 'upcoming' | 'past', cursor?: string, limit: number }} input */
    async (input, ctx) => {
      const me = await v1Viewer(ctx);
      const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.id));
      if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
      return events.clubEvents(
        { clubId: club.id, when: input.when, cursor: input.cursor, limit: input.limit },
        ctx,
      );
    },
  );

  const createClubEvent = useCase(
    'clubs.createClubEvent',
    /** @param {{ id: string, eventId: string, event: any }} input */
    async (input, ctx) => {
      const me = await v1Viewer(ctx);
      const [club, grant] = await read(async (/** @type {any} */ stores) => [
        await stores.clubs.find(input.id),
        await stores.grants.activeOf(me.id, input.id),
      ]);
      if (!visible(club) || club.status !== 'active') throw new ServiceError('NOT_FOUND');
      if (!grant || !memberRights(grant.role).post) {
        throw new ServiceError('FORBIDDEN', { details: { reason: 'not_club_member' } });
      }
      // Every Phase 23 rule still applies (host approval, checks, review, limits).
      return events.createForClub(
        { eventId: input.eventId, event: input.event, clubId: club.id },
        ctx,
      );
    },
  );

  // --- staff ----------------------------------------------------------------------------------

  /** @param {any} h @param {(id: string) => string} pub */
  const adminHandoverView = (h, pub) => ({
    handoverId: h.id,
    club: { clubId: h.clubId, name: h.clubName },
    fromUserId: pub(h.fromUserId),
    toUserId: pub(h.toUserId),
    outgoing: h.outgoing,
    status: h.status,
    decisionReason: h.decisionReason ?? null,
    createdAt: h.createdAt.toISOString(),
    decidedAt: h.decidedAt?.toISOString() ?? null,
  });

  /** @param {readonly string[]} ids */
  async function publicIdsOf(ids) {
    const users = ids.length > 0 ? await identity.getUsersByIds([...new Set(ids)]) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? 'erased-account-0000';
  }

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listHandovers({ status, cursor, limit: max }) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.handovers.list({ status, after: decode(cursor), limit: max + 1 }),
    );
    const page = rows.slice(0, max);
    const pub = await publicIdsOf(
      page.flatMap((/** @type {any} */ h) => [h.fromUserId, h.toUserId]),
    );
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ h) => adminHandoverView(h, pub)),
      nextCursor: rows.length > max && last ? cursorOf({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /**
   * Approve or reject a handover. On approval the successor becomes an admin and the
   * nominating admin an editor, or leaves (their choice at nomination). Both are told.
   * @param {string} id @param {{ decision: 'approve' | 'reject', reason: string }} input
   * @param {string} staffId @param {any} trail
   */
  async function decideHandover(id, input, staffId, trail = null) {
    const pending = await read((/** @type {any} */ stores) => stores.handovers.find(id));
    if (!pending) throw new ServiceError('NOT_FOUND');
    if (pending.status !== 'pending') throw new ServiceError('CONFLICT');
    if (input.decision === 'approve') {
      const club = await read((/** @type {any} */ stores) => stores.clubs.find(pending.clubId));
      const verdict = club ? await successorVerdict(pending.toUserId, club) : 'gone';
      if (verdict !== 'ok') {
        throw new ServiceError('CONFLICT', { message: 'The successor is no longer eligible.' });
      }
    }
    const at = clock.now();
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const club = await stores.clubs.findForUpdate(pending.clubId);
      const h = await stores.handovers.findForUpdate(id);
      if (!h || h.status !== 'pending' || !club) throw new ServiceError('CONFLICT');
      if (input.decision === 'approve') {
        const [from, to] = [
          await stores.grants.activeOf(h.fromUserId, h.clubId),
          await stores.grants.activeOf(h.toUserId, h.clubId),
        ];
        if (!from || from.role !== 'admin' || !to) {
          throw new ServiceError('CONFLICT', {
            message: 'Both people must still be members of the club.',
          });
        }
        await stores.grants.setRole(to.id, 'admin');
        if (h.outgoing === 'leave') {
          await stores.grants.end(from.id, { reason: 'revoked', by: staffId, at });
          await emit(clubGrantEnded, {
            grantId: from.id,
            userId: h.fromUserId,
            clubId: h.clubId,
            reason: 'revoked',
            endedAt: at.toISOString(),
          });
        } else {
          await stores.grants.setRole(from.id, 'editor');
        }
      }
      const status = input.decision === 'approve' ? 'approved' : 'rejected';
      await stores.handovers.decide(id, { status, reason: input.reason, by: staffId, at });
      await emit(clubHandoverDecided, {
        handoverId: id,
        fromUserId: h.fromUserId,
        toUserId: h.toUserId,
        clubName: club.name,
        decision: status,
        decidedAt: at.toISOString(),
      });
      await recordAudit(emit, trail, {
        action: `club.handover_${status}`,
        targetType: 'club',
        targetId: h.clubId,
      });
    });
    logger.info({ handoverId: id, decision: input.decision }, 'club handover decided');
    const row = await read(async (/** @type {any} */ stores) => {
      const h = await stores.handovers.find(id);
      const club = await stores.clubs.find(h.clubId);
      return { ...h, clubName: club?.name ?? '' };
    });
    return adminHandoverView(row, await publicIdsOf([row.fromUserId, row.toUserId]));
  }

  /**
   * An unclaimed club page (no members yet) that a student of its campus can claim.
   * @param {{ clubId: string, name: string, category: string, about?: string, campusId?: string, collegeId?: string }} input
   * @param {string} _staffId @param {any} trail
   */
  async function createClub(input, _staffId, trail = null) {
    const at = clock.now();
    const campus = input.campusId
      ? await read((/** @type {any} */ stores) => stores.clubs.campus(input.campusId))
      : null;
    if (input.campusId && !campus) throw new ServiceError('NOT_FOUND');
    if (campus && input.collegeId && campus.collegeId !== input.collegeId) {
      throw new ServiceError('CONFLICT', { message: 'That campus is of another college.' });
    }
    const collegeId = /** @type {string} */ (campus?.collegeId ?? input.collegeId);
    if (!collegeId || !(await collegesOf([collegeId])).has(collegeId)) {
      throw new ServiceError('NOT_FOUND');
    }
    const nameNormalised = normaliseClubName(input.name);
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const existing = await stores.clubs.find(input.clubId);
      if (existing) {
        // The id is the idempotency key: the same request again is fine.
        if (existing.nameNormalised !== nameNormalised || existing.collegeId !== collegeId) {
          throw new ServiceError('CONFLICT');
        }
        return;
      }
      if (await stores.clubs.findByName(collegeId, nameNormalised)) {
        throw new ServiceError('CONFLICT', { message: 'A club with this name exists.' });
      }
      await stores.clubs.insert({
        id: input.clubId,
        collegeId,
        campusId: campus?.id ?? null,
        name: input.name,
        nameNormalised,
        ...categoryInput(input.category),
        about: input.about ?? '',
        status: 'unclaimed',
        at,
      });
      await recordAudit(emit, trail, {
        action: 'club.created',
        targetType: 'club',
        targetId: input.clubId,
      });
    });
    return access.adminClub(input.clubId);
  }

  /** @param {string} id @param {{ campusId: string, note: string }} input @param {string} _staffId @param {any} trail */
  async function assignCampus(id, input, _staffId, trail = null) {
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const club = await stores.clubs.findForUpdate(id);
      if (!club) throw new ServiceError('NOT_FOUND');
      if (!(await stores.clubs.setCampus(id, input.campusId, clock.now()))) {
        throw new ServiceError('CONFLICT', { message: 'Choose a campus of the club’s college.' });
      }
      await recordAudit(emit, trail, {
        action: 'club.campus_set',
        targetType: 'club',
        targetId: id,
      });
    });
    return access.adminClub(id);
  }

  /** @param {string} id @param {{ verified: boolean, note: string }} input @param {string} _staffId @param {any} trail */
  async function verifyFaculty(id, input, _staffId, trail = null) {
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const club = await stores.clubs.findForUpdate(id);
      if (!club) throw new ServiceError('NOT_FOUND');
      if (!(await stores.clubs.setFacultyVerified(id, input.verified, clock.now()))) {
        throw new ServiceError('CONFLICT', { message: 'The club names no faculty coordinator.' });
      }
      await recordAudit(emit, trail, {
        action: input.verified ? 'club.faculty_verified' : 'club.faculty_unverified',
        targetType: 'club',
        targetId: id,
      });
    });
    return access.adminClub(id);
  }

  async function listCampuses() {
    const rows = await read((/** @type {any} */ stores) => stores.clubs.campuses());
    return {
      items: rows.map((/** @type {any} */ r) => ({
        id: r.id,
        name: `${r.collegeName} · ${r.campusName}`,
      })),
    };
  }

  return {
    nominateClubSuccessor,
    cancelClubHandover,
    listClubEvents,
    createClubEvent,
    admin: {
      createClub,
      assignCampus,
      verifyFaculty,
      listCampuses,
      listHandovers,
      decideHandover,
    },
  };
}
