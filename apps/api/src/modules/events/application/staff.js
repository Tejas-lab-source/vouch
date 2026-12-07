// @ts-check
import { eventApproved, ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';

/**
 * The events admin calls (approval queue, categories, localities, address access log) and the
 * report pipeline steps (Phase 23, ADRs 0106, 0107, 0110). The admin module checks roles and
 * hands over the audit trail; each change is audited in its own transaction.
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./events.js').makeEvents>} events
 */
export function makeStaff(deps, common, events) {
  const { uow, read, clock, newId, settings } = deps;

  /** @param {any} e */
  async function approvalView(e) {
    const [pub, facts, host, upheld, decided] = await Promise.all([
      common.publicIds([e.hostId]),
      read((/** @type {any} */ s) => s.hosts.ratingFacts(e.hostId)),
      read((/** @type {any} */ s) => s.hosts.find(e.hostId)),
      read((/** @type {any} */ s) =>
        s.views.upheldAgainst(e.hostId, new Date(clock.now().getTime() - 365 * 86_400_000)),
      ),
      read((/** @type {any} */ s) => s.hosts.decidedCount(e.hostId)),
    ]);
    return {
      eventId: e.id,
      title: e.title,
      description: e.description,
      rules: e.rules,
      category: e.category,
      tier: e.tier,
      status: e.status,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      area: e.area,
      city: e.city,
      venueType: e.venueType,
      capacity: e.capacity,
      alcohol: e.alcohol,
      womenOnly: e.womenOnly,
      costKind: e.costKind,
      host: {
        userId: pub.get(e.hostId) ?? '',
        hostType: host?.hostType ?? 'student_host',
        eventsHosted: facts.hosted,
        ratingAverage: facts.ratingAverage,
        ratingCount: facts.ratingCount,
        upheldReports: upheld,
        onProbation: decided < settings.probationEvents,
      },
      createdAt: e.createdAt.toISOString(),
      reviewNote: e.reviewNote ?? null,
    };
  }

  const approvals = {
    /** @param {{ tier?: string, cursor?: string, limit: number }} q */
    async list(q) {
      const { decodeCursor, encodeCursor } = await import('./common.js');
      const after = decodeCursor(q.cursor);
      const rows = await read((/** @type {any} */ s) =>
        s.events.listApprovals({
          tier: q.tier,
          afterCreated: after ? new Date(after.c) : undefined,
          afterId: after?.i,
          limit: q.limit + 1,
        }),
      );
      // High-risk tiers first within the page, then oldest.
      const page = rows
        .slice(0, q.limit)
        .sort(
          (/** @type {any} */ a, /** @type {any} */ b) =>
            Number(b.tier !== 'low') - Number(a.tier !== 'low') ||
            a.createdAt.getTime() - b.createdAt.getTime(),
        );
      const last = rows.slice(0, q.limit).at(-1);
      return {
        items: await Promise.all(page.map(approvalView)),
        nextCursor:
          rows.length > q.limit && last
            ? encodeCursor({ c: last.createdAt.toISOString(), i: last.id })
            : null,
      };
    },
    /** @param {{ id: string, decision: 'approve' | 'reject' | 'request_changes', reason?: string, staffId: string, trail: any }} input */
    async decide(input) {
      const at = clock.now();
      const hostId = await uow.run(async ({ stores, emit }) => {
        const e = await stores.events.findForUpdate(input.id);
        if (!e) throw new ServiceError('NOT_FOUND');
        if (e.status !== 'pending_approval') throw new ServiceError('CONFLICT');
        // The tier's flag may have been turned off since: nothing goes live then.
        const status =
          input.decision === 'approve'
            ? 'live'
            : input.decision === 'reject'
              ? 'rejected'
              : 'changes_requested';
        await stores.events.update(e.id, {
          status,
          reviewNote: input.reason ?? null,
          approvedBy: status === 'live' ? 'admin' : null,
          updatedAt: at,
        });
        if (status === 'live') {
          await emit(eventApproved, {
            eventId: e.id,
            hostId: e.hostId,
            tier: e.tier,
            by: 'admin',
            at: at.toISOString(),
          });
        }
        await recordAudit(emit, input.trail, {
          action: `events.event.${input.decision}`,
          targetType: 'event',
          targetId: e.id,
          details: { tier: e.tier },
        });
        return e.hostId;
      });
      deps.metrics.count('vouch_events_decisions_total', 'Admin event decisions.', {
        decision: input.decision,
      });
      await events.notify(hostId, 'event_decided', input.id, `${input.id}:${input.decision}`);
      const fresh = await read((/** @type {any} */ s) => s.events.find(input.id));
      return approvalView(fresh);
    },
    /** @param {{ id: string, reason: string, trail: any }} input */
    async cancel(input) {
      const ok = await events.cancelInternal(input.id, 'admin', {
        trail: input.trail,
        reasonText: input.reason,
      });
      if (!ok) throw new ServiceError('NOT_FOUND');
      return { ok: /** @type {const} */ (true) };
    },
  };

  const catalog = {
    list: async () => ({ items: await read((/** @type {any} */ s) => s.categories.list()) }),
    /** @param {{ key: string, value: any, trail: any }} input */
    async put({ key, value, trail }) {
      return uow.run(async ({ stores, emit }) => {
        const current = await stores.categories.find(key);
        // A category keeps its tier once it has events: the risk rules depend on it.
        if (current && current.tier !== value.tier && (await stores.categories.hasEvents(key))) {
          throw new ServiceError('CONFLICT', {
            message: 'A category with events cannot change tier.',
          });
        }
        await stores.categories.put(key, value);
        await recordAudit(emit, trail, {
          action: 'events.category.put',
          targetType: 'event_category',
          targetId: key,
          details: { tier: value.tier, enabled: value.enabled },
        });
        return { key, ...value };
      });
    },
    /** @param {{ city?: string, cursor?: string, limit: number }} q */
    async listLocalities(q) {
      const rows = await read((/** @type {any} */ s) =>
        s.localities.list({ city: q.city, afterId: q.cursor, limit: q.limit + 1 }),
      );
      const page = rows.slice(0, q.limit);
      return { items: page, nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null };
    },
    /** @param {{ id: string, value: any, trail: any }} input */
    async putLocality({ id, value, trail }) {
      try {
        return await uow.run(async ({ stores, emit }) => {
          await stores.localities.put(id, value);
          await recordAudit(emit, trail, {
            action: 'events.locality.put',
            targetType: 'event_locality',
            targetId: id,
          });
          return { id, ...value };
        });
      } catch (err) {
        if (/** @type {any} */ (err)?.code === '23505') throw new ServiceError('CONFLICT');
        throw err;
      }
    },
  };

  /** Who opened a private address and when: an audited staff read, never the address. */
  const addressAccess = {
    /** @param {{ id: string, cursor?: string, limit: number, staffId: string, trail: any }} q */
    async list(q) {
      const { decodeCursor, encodeCursor } = await import('./common.js');
      const event = await read((/** @type {any} */ s) => s.events.find(q.id));
      if (!event) throw new ServiceError('NOT_FOUND');
      const after = decodeCursor(q.cursor);
      const rows = await read((/** @type {any} */ s) =>
        s.access.list({
          eventId: q.id,
          afterAt: after ? new Date(after.a) : undefined,
          afterId: after?.i,
          limit: q.limit + 1,
        }),
      );
      await uow.run(async ({ emit }) => {
        await recordAudit(emit, q.trail, {
          action: 'events.address_access.read',
          targetType: 'event',
          targetId: q.id,
        });
      });
      const page = rows.slice(0, q.limit);
      const pub = await common.publicIds(page.map((/** @type {any} */ r) => r.userId));
      const last = page.at(-1);
      return {
        items: page.map((/** @type {any} */ r) => ({
          accessId: r.id,
          eventId: r.eventId,
          userId: pub.get(r.userId) ?? '',
          role: r.role,
          at: r.at.toISOString(),
        })),
        nextCursor:
          rows.length > q.limit && last
            ? encodeCursor({ a: last.at.toISOString(), i: last.id })
            : null,
      };
    },
  };

  // --- Report pipeline steps (safety owns the pipelines; ADR 0041) -------------------------

  const NOT_OURS = { snapshot: {}, imageIds: [], refuse: /** @type {const} */ ('NOT_FOUND') };

  /** `safety.contentEvidence` for targetType `event`. The snapshot never holds the address. */
  const contentEvidenceStep = {
    id: 'events.contentEvidence',
    order: 20,
    timeoutMs: 2000,
    /** @param {{ targetType: string, targetRef: string, reporterId: string }} input */
    run: async (input) => {
      if (input.targetType !== 'event') return NOT_OURS;
      const e = await read((/** @type {any} */ s) => s.events.find(input.targetRef));
      if (!e) return NOT_OURS;
      return {
        snapshot: {
          title: e.title,
          description: e.description,
          rules: e.rules,
          category: e.category,
          tier: e.tier,
          area: e.area,
          city: e.city,
          venueType: e.venueType,
          startsAt: e.startsAt.toISOString(),
          costKind: e.costKind,
          alcohol: e.alcohol,
          hostId: e.hostId,
        },
        imageIds: [],
        refuse: null,
      };
    },
  };

  /** `safety.contentAction` for targetType `event`: disable first, restore, or remove. */
  const contentActionStep = {
    id: 'events.contentAction',
    order: 20,
    timeoutMs: 5000,
    /** @param {{ action: 'disable' | 'restore' | 'remove', targetType: string, targetRef: string, reason: string | null }} input */
    run: async (input) => {
      if (input.targetType !== 'event') return { applied: false };
      const at = clock.now();
      return uow.run(async ({ stores }) => {
        const e = await stores.events.findForUpdate(input.targetRef);
        if (!e) return { applied: false };
        if (input.action === 'disable') {
          await stores.events.update(e.id, { status: 'disabled', disabledAt: at, updatedAt: at });
        } else if (input.action === 'restore') {
          if (e.status === 'disabled')
            await stores.events.update(e.id, { status: 'live', disabledAt: null, updatedAt: at });
        } else {
          await stores.events.update(e.id, {
            status: 'cancelled',
            cancelledReason: 'admin',
            reviewNote: input.reason ?? 'Removed after a report.',
            updatedAt: at,
          });
        }
        return { applied: true };
      });
    },
  };

  return { approvals, catalog, addressAccess, contentEvidenceStep, contentActionStep, newId };
}
