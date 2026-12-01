// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import {
  categoryOf,
  decodeCursor,
  encodeCursor,
  legacyReason,
  priorityOf,
  REPORT_ACTIONS,
  shouldAutoHide,
  slaDueAt,
} from '../domain/reports.js';

export const CONTENT_EVIDENCE = 'safety.contentEvidence';
export const CONTENT_ACTION = 'safety.contentAction';
const DAY_MS = 24 * 3600 * 1000;

/**
 * Reports on content (Phase 15B, ADR 0041): a club post or a club. The same categories,
 * priorities, deadlines and "disable first" rules as reports on users, but the report names
 * no user: posters are anonymous, and the module that owns the content (clubs) gives the
 * evidence (`safety.contentEvidence`) and applies disable, restore and remove
 * (`safety.contentAction`). Both are pipelines, so safety never depends on that module.
 * @param {import('../ports.js').SafetyDeps & { casesFlow?: { flow: any, settings: any }, settings: any }} deps
 */
export function makeContentReports(deps) {
  const { useCase, uow, read, identity, rateLimiter, clock, logger } = deps;
  const newId = /** @type {() => string} */ (deps.newId);
  const pipelines = /** @type {any} */ (deps).pipelines;
  const cases = () => /** @type {any} */ (deps).casesFlow;

  /**
   * The owner's snapshot of the reported content (fail closed: no owner, no report).
   * @param {{ reporterId: string, targetType: 'post' | 'club', targetRef: string, photoIndexes: number[] }} input
   */
  async function evidenceFor(input) {
    const results = await pipelines.collect(CONTENT_EVIDENCE, input);
    if (results.length === 0) throw new ServiceError('TEMPORARILY_UNAVAILABLE');
    const found = results.find((/** @type {any} */ r) => !r.value.refuse);
    if (!found) throw new ServiceError('NOT_FOUND');
    return /** @type {{ snapshot: Record<string, unknown>, imageIds: string[] }} */ (found.value);
  }

  const reportContent = useCase(
    'safety.reportContent',
    /** @param {{ targetType: 'post' | 'club', targetId: string, category: string, note?: string, photoIndexes?: number[], photosAreMine?: boolean }} input */
    async (input, ctx) => {
      const reporterId = /** @type {string} */ (ctx.actor?.userId);
      await /** @type {any} */ (identity).assertActive(reporterId);
      const flow = cases()?.flow;
      await rateLimiter.hit([
        {
          key: `safety:reports:${reporterId}`,
          max: flow ? await flow.reportsPerDayFor(reporterId) : deps.settings.reportsPerDay,
          windowMs: DAY_MS,
        },
      ]);
      const { snapshot, imageIds } = await evidenceFor({
        reporterId,
        targetType: input.targetType,
        targetRef: input.targetId,
        photoIndexes: input.photoIndexes ?? [],
      });
      const now = clock.now();
      const category = categoryOf(input.category, { photosAreMine: input.photosAreMine });
      const priority = priorityOf(category);
      const row = {
        id: newId(),
        reporterId,
        targetId: null,
        targetType: input.targetType,
        targetRef: input.targetId,
        context: input.targetType,
        reason: legacyReason(category),
        category,
        priority,
        via: /** @type {const} */ ('app'),
        slaDueAt: slaDueAt(priority, now, cases()?.settings.sla ?? DEFAULT_SLA),
        evidence: { snapshot, note: input.note ?? null },
        photoIds: imageIds,
        messageSeqs: [],
        conversationId: null,
        createdAt: now,
      };
      await uow.run(({ stores }) => stores.reports.insert(row));
      // "Disable first" for NCII and a suspected minor, bursts and the investigation threshold.
      const followUp = flow ? await flow.afterFiled(row) : { allowAutoHide: true };
      if (followUp.allowAutoHide && priority === 'standard') await autoDisable(row, followUp);
      return { reportId: row.id, status: /** @type {const} */ ('open') };
    },
    { idempotent: true },
  );

  /**
   * Enough distinct eligible people reporting the same content disables it pending review,
   * like the auto-hide of a profile.
   * @param {any} row @param {{ eligible?: (ids: string[]) => Promise<string[]> }} followUp
   */
  async function autoDisable(row, followUp) {
    const since = new Date(clock.now().getTime() - deps.settings.autohideDays * DAY_MS);
    const recent = await read((stores) =>
      stores.reports.recentAgainstRef(row.targetType, row.targetRef, since),
    );
    const ids = recent.map((/** @type {any} */ r) => r.reporterId);
    const count = followUp.eligible ? (await followUp.eligible(ids)).length : new Set(ids).size;
    if (!shouldAutoHide(count, deps.settings.autohideReporters)) return;
    try {
      await cases()?.flow.contentAction(row, 'disable');
      await uow.run(({ stores }) => stores.cases.markDisabled(row.id, clock.now()));
    } catch (err) {
      logger.error({ err, reportId: row.id }, 'content auto-disable failed');
    }
  }

  /** @param {any} row @param {(id: string) => string} pub */
  const view = (row, pub) => ({
    reportId: row.id,
    status: row.status,
    targetType: row.targetType,
    targetId: row.targetRef,
    category: row.category ?? row.reason,
    priority: row.priority ?? 'standard',
    slaDueAt: row.slaDueAt?.toISOString() ?? null,
    contentDisabledAt: row.contentDisabledAt?.toISOString() ?? null,
    restoredAt: row.restoredAt?.toISOString() ?? null,
    burst: row.burst ?? false,
    reporterId: pub(row.reporterId),
    note: row.evidence?.note ?? null,
    snapshot: row.evidence?.snapshot ?? {},
    resolution: row.resolution ?? null,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
  });

  /** @param {readonly string[]} ids */
  async function publicIdsOf(ids) {
    const users = ids.length > 0 ? await identity.getUsersByIds([...new Set(ids)]) : [];
    const map = new Map(users.map((u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? 'erased-account-0000';
  }

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listContentReports({ status, cursor, limit }) {
    const rows = await read((stores) =>
      stores.reports.listContent({ status, after: decodeCursor(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.reporterId));
    const last = /** @type {any} */ (page.at(-1));
    return {
      items: page.map((/** @type {any} */ r) => view(r, pub)),
      nextCursor:
        rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /**
   * A moderator's decision on a content report:
   * - `restore`: the content was disabled; give it back and mark the report wrongful
   * - `hide`: keep (or make) it disabled; the report is upheld
   * - `remove`: the owning module deletes the content, with the reason (the poster is told)
   * - `dismiss`: nothing was wrong and nothing is disabled
   * @param {string} id
   * @param {{ action: 'dismiss' | 'restore' | 'hide' | 'remove', note: string }} input
   * @param {string} actorId @param {any} trail
   */
  async function actOnContentReport(id, input, actorId, trail = null) {
    const row = await read((stores) => stores.reports.find(id));
    if (!row || row.targetType === 'user') throw new ServiceError('NOT_FOUND');
    if (row.status !== 'open') throw new ServiceError('CONFLICT');
    const flow = cases()?.flow;
    if (input.action === 'restore') {
      if (!row.contentDisabledAt) {
        throw new ServiceError('CONFLICT', { message: 'Nothing was disabled for this report.' });
      }
      await flow.restore(row, actorId, trail);
    }
    if (input.action === 'dismiss' && row.contentDisabledAt && !row.restoredAt) {
      throw new ServiceError('CONFLICT', {
        message: 'The content is disabled: restore it, or keep it disabled.',
      });
    }
    if (input.action === 'hide' && !row.contentDisabledAt) {
      await flow.contentAction(row, 'disable');
      await uow.run(({ stores }) => stores.cases.markDisabled(id, clock.now()));
    }
    if (input.action === 'remove') await flow.contentAction(row, 'remove', input.note);
    await uow.run(async ({ stores, emit }) => {
      const locked = await stores.reports.findForUpdate(id);
      if (locked?.status !== 'open') throw new ServiceError('CONFLICT');
      await stores.cases.markReviewed(id, clock.now());
      await stores.reports.resolve(id, {
        status: REPORT_ACTIONS.get(input.action),
        resolution: input.action,
        by: actorId,
        note: input.note,
        at: clock.now(),
      });
      await recordAudit(emit, trail, {
        action: `report.${input.action}`,
        targetType: 'report',
        targetId: id,
      });
    });
    const fresh = await read((stores) => stores.reports.find(id));
    return view(fresh, await publicIdsOf([fresh.reporterId]));
  }

  return { reportContent, listContentReports, actOnContentReport };
}

const DEFAULT_SLA = {
  nciiActionHours: 2,
  nciiAlertHours: 1,
  priorityReviewHours: 24,
  priorityAlertHours: [12, 20],
};
