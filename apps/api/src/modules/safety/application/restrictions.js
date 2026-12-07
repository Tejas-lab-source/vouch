// @ts-check
import { featureRestricted, featureRestrictionLifted, ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { SYSTEM_ACTOR_ID, decodeCursor, encodeCursor } from '../domain/reports.js';

/**
 * Feature restrictions (Phase 18, ADR 0069): stop one feature for one person, nothing else.
 * Staff create and lift them (audited in the same transaction, ADR 0025). The radar module asks
 * `restrictionsAmong`; automatic restrictions (weighted reports, location anomalies) call
 * `autoRestrict` and wait in the review queue until a moderator keeps or lifts them.
 * @param {{
 *   uow: import('../../../platform/uow.js').UnitOfWork<import('../ports.js').SafetyStores>,
 *   read: <T>(fn: (stores: import('../ports.js').SafetyStores) => Promise<T>) => Promise<T>,
 *   identity: any, clock: { now: () => Date }, newId: () => string,
 * }} deps
 */
export function makeRestrictions(deps) {
  const { uow, read, identity, clock, newId } = deps;

  /** @param {readonly string[]} ids */
  async function publicIdsOf(ids) {
    const unique = [...new Set(ids)].filter((id) => id !== SYSTEM_ACTOR_ID);
    const users = unique.length > 0 ? await identity.getUsersByIds(unique) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? '00000000-0000-0000-0000-000000000000';
  }

  /** @param {any} row @param {(id: string) => string} pub */
  const view = (row, pub) => ({
    restrictionId: row.id,
    userId: pub(row.userId),
    feature: row.feature,
    source: row.source,
    trigger: row.trigger,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    liftedAt: row.liftedAt?.toISOString() ?? null,
    review: row.review,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  });

  /** Whether an open row still applies. @param {any} row @param {Date} now */
  const inForce = (row, now) =>
    !row.liftedAt && (row.expiresAt === null || row.expiresAt === undefined || row.expiresAt > now);

  /**
   * Restricts a user from a feature. An expired but unlifted restriction is lifted first.
   * CONFLICT when one is already in force.
   * @param {{ userId: string, feature: 'radar' | 'gossip' | 'search' | 'events_host', reason: string, source: 'admin' | 'auto', trigger: 'admin' | 'reports' | 'anomaly' | 'blocked_posts', actorId?: string, expiresAt?: string | null, reports?: { reportId: string, weight: number }[], anomalyCount?: number | null, trail?: import('../../../platform/uow.js').AuditTrail | null, targetId?: string }} input
   */
  async function create(input) {
    const now = clock.now();
    const expiry = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiry && expiry <= now) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: 'The restriction must end in the future.',
      });
    }
    const id = newId();
    const actorId = input.actorId ?? SYSTEM_ACTOR_ID;
    const row = await uow.run(async ({ stores, emit }) => {
      const open = await stores.restrictions.openFor(input.userId, input.feature);
      if (open) {
        if (inForce(open, now)) throw new ServiceError('CONFLICT');
        await stores.restrictions.lift(open.id, SYSTEM_ACTOR_ID, now);
        await emit(featureRestrictionLifted, {
          userId: input.userId,
          feature: input.feature,
          restrictionId: open.id,
          liftedAt: now.toISOString(),
        });
      }
      const created = {
        id,
        userId: input.userId,
        feature: input.feature,
        source: input.source,
        trigger: input.trigger,
        reason: input.reason,
        createdBy: actorId,
        createdAt: now,
        expiresAt: expiry,
        liftedAt: null,
        review: input.source === 'auto' ? 'pending' : 'not_needed',
        reviewedAt: null,
        anomalyCount: input.anomalyCount ?? null,
      };
      await stores.restrictions.insert(created);
      if (input.reports?.length) await stores.restrictions.addReports(id, input.reports);
      await emit(featureRestricted, {
        userId: input.userId,
        feature: input.feature,
        restrictionId: id,
        restrictedAt: now.toISOString(),
      });
      await recordAudit(emit, input.trail ?? null, {
        action: 'restriction.create',
        targetType: 'user',
        targetId: input.targetId ?? input.userId,
        details: { restrictionId: id, feature: input.feature, source: input.source },
      });
      return created;
    });
    return view(row, await publicIdsOf([input.userId]));
  }

  /**
   * Restricts a user automatically; a user who is already restricted is left alone (no error).
   * The restriction is queued for review.
   * @param {Omit<Parameters<typeof create>[0], 'source' | 'actorId' | 'trail'>} input
   */
  async function autoRestrict(input) {
    try {
      return await create({ ...input, source: 'auto', actorId: SYSTEM_ACTOR_ID });
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'CONFLICT') return null;
      throw error;
    }
  }

  /**
   * Lifts a restriction (idempotent; emits `feature.restriction_lifted.v1` once). A pending
   * review closes as "lifted".
   * @param {string} id @param {string} actorId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function lift(id, actorId, trail = null) {
    const now = clock.now();
    const row = await uow.run(async ({ stores, emit }) => {
      const found = await stores.restrictions.findForUpdate(id);
      if (!found) throw new ServiceError('NOT_FOUND');
      await recordAudit(emit, trail, {
        action: 'restriction.lift',
        targetType: 'restriction',
        targetId: id,
      });
      if (found.liftedAt) return found;
      await stores.restrictions.lift(id, actorId, now);
      await emit(featureRestrictionLifted, {
        userId: found.userId,
        feature: found.feature,
        restrictionId: id,
        liftedAt: now.toISOString(),
      });
      return {
        ...found,
        liftedAt: now,
        ...(found.review === 'pending' ? { review: 'lifted', reviewedAt: now } : {}),
      };
    });
    return view(row, await publicIdsOf([row.userId]));
  }

  /**
   * A moderator keeps an automatic restriction after review.
   * @param {string} id @param {string} actorId
   * @param {import('../../../platform/uow.js').AuditTrail | null} [trail]
   */
  async function keep(id, actorId, trail = null) {
    const now = clock.now();
    const row = await uow.run(async ({ stores, emit }) => {
      const found = await stores.restrictions.findForUpdate(id);
      if (!found) throw new ServiceError('NOT_FOUND');
      if (found.review === 'kept') return found;
      if (found.review !== 'pending') throw new ServiceError('CONFLICT');
      await stores.restrictions.keep(id, actorId, now);
      await recordAudit(emit, trail, {
        action: 'restriction.keep',
        targetType: 'restriction',
        targetId: id,
      });
      return { ...found, review: 'kept', reviewedAt: now };
    });
    return view(row, await publicIdsOf([row.userId]));
  }

  /** @param {{ active: boolean, review: 'pending' | 'any', feature?: 'radar' | 'gossip' | 'search' | 'events_host', cursor?: string, limit: number }} query */
  async function list({ active, review, feature, cursor, limit }) {
    const rows = await read((stores) =>
      stores.restrictions.list({
        active,
        review,
        feature: feature ?? null,
        before: decodeCursor(cursor),
        limit: limit + 1,
        now: clock.now(),
      }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ r) => view(r, pub)),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /** @param {string} id */
  async function get(id) {
    const [row, reports] = await read(async (stores) => [
      await stores.restrictions.find(id),
      await stores.restrictions.reports(id),
    ]);
    if (!row) throw new ServiceError('NOT_FOUND');
    const pub = await publicIdsOf([row.userId]);
    return {
      ...view(row, pub),
      reports: reports.map((/** @type {any} */ r) => ({
        reportId: r.reportId,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
        weight: r.weight,
      })),
      anomalyCount: row.anomalyCount ?? null,
    };
  }

  /** Lifts restrictions whose end has passed (nightly job). @param {number} [limit] */
  async function liftExpired(limit = 500) {
    const now = clock.now();
    const rows = await read((stores) => stores.restrictions.expired(now, limit));
    for (const row of rows) {
      await uow.run(async ({ stores, emit }) => {
        const found = await stores.restrictions.findForUpdate(row.id);
        if (!found || found.liftedAt) return;
        await stores.restrictions.lift(row.id, SYSTEM_ACTOR_ID, now);
        await emit(featureRestrictionLifted, {
          userId: found.userId,
          feature: found.feature,
          restrictionId: row.id,
          liftedAt: now.toISOString(),
        });
      });
    }
    return rows.length;
  }

  /**
   * Which of these users are restricted from a feature right now (the radar's check).
   * @param {readonly string[]} userIds @param {'radar' | 'gossip' | 'search' | 'events_host'} feature
   */
  async function restrictedAmong(userIds, feature) {
    if (userIds.length === 0) return [];
    const now = clock.now();
    const rows = await read((stores) => stores.restrictions.activeAmong(userIds, feature, now));
    return /** @type {string[]} */ (rows);
  }

  return { create, autoRestrict, lift, keep, list, get, liftExpired, restrictedAmong };
}
