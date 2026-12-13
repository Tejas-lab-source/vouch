// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { campusLabel, resolveCampus } from '../domain/campus.js';

const DAY = 86_400_000;
/** Campus change requests a student may send in 30 days. */
export const CAMPUS_REQUESTS_PER_MONTH = 3;

/**
 * Phase 26 (stage A): the student's college and campus. The college is the one the verified
 * email domain (or a reviewed ID card) gave at sign-up; the campus is asked once when the college
 * has more than one. Changing it later is a request an admin approves. Behind `college_hub.v1`.
 * @param {import('../ports.js').IdentityDeps} deps
 */
export function makeCampus(deps) {
  const { useCase, uow, read, clock, newId, rateLimiter } = deps;
  const hubOn = deps.collegeHubOn ?? (async () => false);

  /** @param {any} row */
  const campusView = (row) => (row ? { id: row.id, name: row.name, slug: row.slug } : null);

  /**
   * `{ cluster, college, campus, campuses, needsCampus, label }` of one user, or null.
   * @param {import('../ports.js').IdentityStores} stores @param {string} userId
   */
  async function contextIn(stores, userId) {
    const row = await stores.campus.contextOf(userId);
    if (!row) return null;
    const campuses = await stores.campus.campusesOf([row.collegeId]);
    const { campus, needsCampus } = resolveCampus({ campusId: row.campusId, campuses });
    const college = { id: row.collegeId, name: row.collegeName, shortName: row.collegeShortName };
    return {
      cluster: { id: row.clusterId, name: row.clusterName ?? null },
      college,
      campus: campusView(campus),
      campuses: campuses.map(campusView),
      needsCampus,
      label: campusLabel({ college, campus, campusCount: campuses.length }),
    };
  }

  /** The context plus the pending request, for the student's own screens. @param {string} userId */
  async function mine(userId) {
    return read(async (stores) => {
      const context = await contextIn(stores, userId);
      if (!context) throw new ServiceError('NOT_FOUND');
      const pending = await stores.campus.pendingOf(userId);
      const to = pending ? context.campuses.find((c) => c?.id === pending.toCampusId) : null;
      return {
        ...context,
        pendingRequest:
          pending && to
            ? {
                id: pending.id,
                toCampus: to,
                status: pending.status,
                createdAt: pending.createdAt.toISOString(),
              }
            : null,
      };
    });
  }

  /** @param {any} ctx */
  async function gate(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await read((stores) => stores.users.findById(userId));
    if (!user) throw new ServiceError('UNAUTHENTICATED');
    if (!(await hubOn({ userId, collegeId: user.collegeId }))) {
      throw new ServiceError('FEATURE_DISABLED');
    }
    return userId;
  }

  const getMyCampus = useCase('identity.getMyCampus', async (_input, ctx) => mine(await gate(ctx)));

  const setMyCampus = useCase(
    'identity.setMyCampus',
    /** @param {{ campusId: string }} input */
    async ({ campusId }, ctx) => {
      const userId = await gate(ctx);
      await uow.run(async ({ stores }) => {
        const context = await contextIn(stores, userId);
        if (!context) throw new ServiceError('NOT_FOUND');
        if (!context.needsCampus) {
          throw new ServiceError('CONFLICT', {
            message: 'Your campus is already set. Ask for a change instead.',
          });
        }
        if (!context.campuses.some((c) => c?.id === campusId)) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Pick a campus of your college.',
          });
        }
        if (!(await stores.campus.setIfUnset(userId, campusId))) {
          throw new ServiceError('CONFLICT', { message: 'Your campus is already set.' });
        }
      });
      return mine(userId);
    },
  );

  const requestCampusChange = useCase(
    'identity.requestCampusChange',
    /** @param {{ campusId: string, reason?: string }} input */
    async ({ campusId, reason = '' }, ctx) => {
      const userId = await gate(ctx);
      await rateLimiter.hit([{ key: `identity:campus:user:${userId}`, max: 5, windowMs: DAY }]);
      const at = clock.now();
      await uow.run(async ({ stores }) => {
        const context = await contextIn(stores, userId);
        if (!context) throw new ServiceError('NOT_FOUND');
        if (!context.campuses.some((c) => c?.id === campusId) || context.campus?.id === campusId) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Pick another campus of your college.',
          });
        }
        if (await stores.campus.pendingOf(userId)) {
          throw new ServiceError('CONFLICT', { message: 'You already have a pending request.' });
        }
        const recent = await stores.campus.requestsSince(userId, new Date(at.getTime() - 30 * DAY));
        if (recent >= CAMPUS_REQUESTS_PER_MONTH) {
          throw new ServiceError('RATE_LIMITED', {
            message: 'You have asked to change campus too often. Try again later.',
          });
        }
        await stores.campus.insertRequest({
          id: newId(),
          userId,
          fromCampusId: context.campus?.id ?? null,
          toCampusId: campusId,
          reason,
          at,
        });
      });
      return mine(userId);
    },
  );

  const cancelCampusChange = useCase('identity.cancelCampusChange', async (_input, ctx) => {
    const userId = await gate(ctx);
    await uow.run(({ stores }) => stores.campus.cancelPending(userId, clock.now()));
    return mine(userId);
  });

  // --- Staff (called by the admin module with an audit trail) ---------------------------

  /** @param {import('../ports.js').IdentityStores} stores @param {import('../ports.js').CampusRequestRow[]} rows */
  async function adminRows(stores, rows) {
    if (rows.length === 0) return [];
    const users = await stores.users.findManyByIds([...new Set(rows.map((r) => r.userId))]);
    const byUser = new Map(users.map((u) => [u.id, u]));
    const collegeIds = [...new Set(users.map((u) => u.collegeId))];
    const campuses = await stores.campus.campusesOf(collegeIds);
    const campusName = new Map(campuses.map((c) => [c.id, c.name]));
    const colleges = new Map(
      (await deps.colleges.all()).map((c) => [c.id, c.shortName ?? c.name ?? '']),
    );
    return rows.map((r) => {
      const user = byUser.get(r.userId);
      return {
        id: r.id,
        userId: user?.publicId ?? 'deleted',
        college: (user && colleges.get(user.collegeId)) ?? '',
        fromCampus: r.fromCampusId ? (campusName.get(r.fromCampusId) ?? null) : null,
        toCampus: campusName.get(r.toCampusId) ?? '',
        reason: r.reason,
        status: r.status,
        note: r.note ?? null,
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      };
    });
  }

  const staff = {
    /** @param {{ status: 'pending' | 'approved' | 'rejected', limit: number, cursor?: string }} input */
    async listRequests(input) {
      const cursor = input.cursor
        ? JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8'))
        : null;
      return read(async (stores) => {
        const rows = await stores.campus.listRequests(input.status, {
          limit: input.limit + 1,
          cursor: cursor ? { at: new Date(cursor.at), id: cursor.id } : null,
        });
        const pageRows = rows.slice(0, input.limit);
        const last = pageRows.at(-1);
        return {
          items: await adminRows(stores, pageRows),
          nextCursor:
            rows.length > input.limit && last
              ? Buffer.from(
                  JSON.stringify({ at: last.createdAt.toISOString(), id: last.id }),
                ).toString('base64url')
              : null,
        };
      });
    },
    /** @param {{ id: string, decision: 'approved' | 'rejected', note?: string, staffId: string, trail: any }} input */
    async decideRequest(input) {
      const at = clock.now();
      return uow.run(async ({ stores, emit }) => {
        const row = await stores.campus.requestForUpdate(input.id);
        if (!row) throw new ServiceError('NOT_FOUND');
        if (row.status !== 'pending') {
          throw new ServiceError('CONFLICT', { message: 'This request was already decided.' });
        }
        const note = input.note?.trim() || null;
        await stores.campus.decide(row.id, {
          status: input.decision,
          staffId: input.staffId,
          note,
          at,
        });
        if (input.decision === 'approved') await stores.campus.set(row.userId, row.toCampusId);
        await recordAudit(emit, input.trail, {
          action: `identity.campus_request_${input.decision}`,
          targetType: 'campus_change_request',
          targetId: row.id,
        });
        const [view] = await adminRows(stores, [
          { ...row, status: input.decision, note, reviewedAt: at, reviewedBy: input.staffId },
        ]);
        return view;
      });
    },
  };

  /**
   * `getUserCampusContext(userId)` for other modules: `{ cluster, college, campus, campuses,
   * needsCampus, label }`, or null for an unknown user. Not gated (callers check their own flag).
   * @param {string} userId
   */
  const getUserCampusContext = (userId) => read((stores) => contextIn(stores, userId));

  return {
    getMyCampus,
    setMyCampus,
    requestCampusChange,
    cancelCampusChange,
    staff,
    getUserCampusContext,
  };
}
