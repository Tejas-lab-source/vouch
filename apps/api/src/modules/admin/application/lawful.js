// @ts-check
import { ServiceError } from '@vouch/contracts';

const HOUR_MS = 3600_000;

/**
 * Lawful requests (Phase 15A, ADR 0036). Admin only.
 * - Recording a request places a legal hold at once (preservation), and needs at least
 *   `approvers` active admins; with fewer it is refused and the manual runbook applies.
 * - A different admin decides: one rejection rejects (and releases the hold); `approvers - 1`
 *   approvals from admins other than the requester approve it.
 * - Approval builds the package (only the requested scope), watermarks it, seals it and keeps
 *   it for `ttlHours`. The disclosure record is append-only; the package itself expires.
 * - Every step is audited; contact data is decrypted by identity, which logs the access.
 * @param {import('../ports.js').AdminDeps & { pii: { seal: (p: string | Buffer, aad: string) => Buffer, open: (s: Buffer, aad: string) => Buffer }, sha256: (text: string) => string, lawfulSettings: { approvers: number, ttlHours: number } }} deps
 * @param {{ action: Function, reader: Function, auditIn: Function, userIdOf: (publicId: string) => Promise<any>, encodeCursor: Function, decodeCursor: Function }} helpers
 */
export function makeLawful(deps, helpers) {
  const { uow, read, identity, profiles, safety, clock, newId, pii, sha256 } = deps;
  const { approvers, ttlHours } = deps.lawfulSettings;
  const { action, reader, auditIn, userIdOf } = helpers;
  /** @param {string} id */
  const aad = (id) => `admin.lawful:${id}`;

  /** The response view of requests, with names, decisions and the disclosure. @param {any[]} rows */
  async function views(rows) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    /** @type {[any[], any[]]} */
    const [decisions, disclosures] = await read(async (stores) => [
      await stores.lawful.decisionsOf(ids),
      await stores.lawful.disclosuresOf(ids),
    ]);
    const staffIds = [
      ...new Set([...rows.map((r) => r.requestedBy), ...decisions.map((d) => d.adminId)]),
    ];
    const names = await read((stores) => stores.staff.namesOf(staffIds));
    const users = await identity.getUsersByIds([...new Set(rows.map((r) => r.subjectUserId))]);
    const publicIds = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    const now = clock.now();
    return Promise.all(
      rows.map(async (r) => {
        const mine = decisions.filter((d) => d.requestId === r.id);
        const disclosure = disclosures.filter((d) => d.requestId === r.id).at(-1);
        const holds = await identity.activeLegalHolds(r.subjectUserId);
        return {
          requestId: r.id,
          userId: publicIds.get(r.subjectUserId) ?? null,
          authority: r.authority,
          reference: r.reference,
          legalBasis: r.legalBasis,
          scope: r.scope,
          status: r.status,
          requestedBy: names.get(r.requestedBy) ?? 'Former staff',
          decisions: mine.map((d) => ({
            by: names.get(d.adminId) ?? 'Former staff',
            decision: d.decision,
            at: d.decidedAt.toISOString(),
          })),
          approvalsNeeded: Math.max(
            0,
            approvers - 1 - mine.filter((d) => d.decision === 'approve').length,
          ),
          holdActive: holds.some((/** @type {any} */ h) => h.id === r.holdId),
          disclosure:
            disclosure && disclosure.expiresAt > now
              ? { watermark: disclosure.watermark, expiresAt: disclosure.expiresAt.toISOString() }
              : null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  }
  /** @param {any} row */
  const viewOf = async (row) => /** @type {any} */ ((await views([row]))[0]);

  const createLawfulRequest = action(
    'createLawfulRequest',
    'admin',
    /** @param {{ userId: string, authority: string, reference: string, legalBasis: string, scope: string[] }} input */
    async (input, /** @type {any} */ staff, /** @type {any} */ trail) => {
      const admins = await read((stores) => stores.staff.countActiveAdmins());
      if (admins < approvers) {
        throw new ServiceError('LAWFUL_APPROVERS_UNAVAILABLE', {
          message: `A lawful request needs ${approvers} admins (the requester and a different approver); there ${admins === 1 ? 'is' : 'are'} ${admins}. Handle this one manually with the lawyer (docs/runbooks/lawful-requests.md).`,
        });
      }
      const user = await userIdOf(input.userId);
      const id = newId();
      const { holdId } = await identity.placeLegalHold(user.id, {
        reason: `Lawful request ${id}`,
        reference: id,
        staffId: staff.id,
      });
      await uow.run(async ({ stores }) => {
        await stores.lawful.insert({
          id,
          subjectUserId: user.id,
          authority: input.authority,
          reference: input.reference,
          legalBasis: input.legalBasis,
          scope: [...new Set(input.scope)],
          requestedBy: staff.id,
          holdId,
          at: clock.now(),
        });
        await auditIn(stores, trail, {
          action: 'lawful.requested',
          targetType: 'lawful_request',
          targetId: id,
          details: { scope: input.scope.length },
        });
      });
      return viewOf(await read((stores) => stores.lawful.find(id)));
    },
  );

  const listLawfulRequests = reader(
    'listLawfulRequests',
    'admin',
    /** @param {{ status: string, cursor?: string, limit?: number }} q */
    async ({ status, cursor, limit = 20 }) => {
      const after = helpers.decodeCursor(cursor);
      const rows = await read((stores) => stores.lawful.list({ status, after, limit: limit + 1 }));
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: await views(page),
        nextCursor:
          rows.length > limit && last
            ? helpers.encodeCursor({ at: last.createdAt, id: last.id })
            : null,
      };
    },
  );

  /**
   * The package: only the scope asked for, each part carrying the watermark.
   * @param {any} row @param {string} watermark @param {string} staffId
   */
  async function buildPackage(row, watermark, staffId) {
    const scope = new Set(row.scope);
    const userId = row.subjectUserId;
    /** @type {Record<string, unknown>} */
    const pkg = {
      watermark,
      request: {
        requestId: row.id,
        authority: row.authority,
        reference: row.reference,
        legalBasis: row.legalBasis,
        scope: row.scope,
      },
      generatedAt: clock.now().toISOString(),
    };
    const part = (/** @type {unknown} */ data) => ({ watermark, data });
    if (scope.has('account')) pkg.account = part(await identity.getUser(userId));
    if (scope.has('contact')) {
      pkg.contact = part(
        await identity.contactsForLawfulRequest(userId, { staffId, reference: row.id }),
      );
    }
    if (scope.has('profile')) pkg.profile = part(await profiles.getStaffCard(userId));
    if (scope.has('activity')) {
      const all = /** @type {any} */ (await identity.personalDataOf(userId));
      // Phase 16 (ADR 0056): of the interaction log a lawful request gets counts by kind, never
      // the rows (who a person looked at, passed or liked is not within "activity").
      // Phase 17: nor the derived taste summary or test groups (`recommendations`, ADR 0060).
      const {
        interactions: _rows,
        recommendations: _taste,
        ...discovery
      } = all.data?.discovery ?? {};
      pkg.activity = part({ ...all, data: { ...all.data, discovery } });
    }
    if (scope.has('moderation')) pkg.moderation = part(await safety.moderation.userFacts(userId));
    // Phase 15B (ADR 0044): what the account did as a club poster, with every post version.
    if (scope.has('clubs'))
      pkg.clubs = part(await /** @type {any} */ (deps).clubs.lawfulExport(userId));
    // Phase 19 (ADR 0072): the author of anonymous Gossip posts is in scope of a lawful request.
    if (scope.has('gossip'))
      pkg.gossip = part(await /** @type {any} */ (deps).gossip.lawfulExport(userId));
    return pkg;
  }

  const decideLawfulRequest = action(
    'decideLawfulRequest',
    'admin',
    /** @param {{ id: string, decision: 'approve' | 'reject', note: string }} input */
    async ({ id, decision, note }, /** @type {any} */ staff, /** @type {any} */ trail) => {
      const row = await read((stores) => stores.lawful.find(id));
      if (!row) throw new ServiceError('NOT_FOUND');
      if (row.requestedBy === staff.id) {
        throw new ServiceError('FORBIDDEN', {
          message: 'The admin who recorded a lawful request cannot decide it.',
        });
      }
      const now = clock.now();
      const outcome = await uow.run(async ({ stores }) => {
        const locked = await stores.lawful.findForUpdate(id);
        if (locked.status !== 'pending') throw new ServiceError('CONFLICT');
        const inserted = await stores.lawful.insertDecision({
          requestId: id,
          adminId: staff.id,
          decision,
          note,
          at: now,
        });
        if (!inserted) throw new ServiceError('CONFLICT', { message: 'You already decided.' });
        await auditIn(stores, trail, {
          action: `lawful.${decision === 'approve' ? 'approved' : 'rejected'}`,
          targetType: 'lawful_request',
          targetId: id,
        });
        if (decision === 'reject') {
          await stores.lawful.setStatus(id, 'rejected', now);
          return 'rejected';
        }
        const approvals = (await stores.lawful.decisionsOf([id])).filter(
          (/** @type {any} */ d) => d.decision === 'approve' && d.adminId !== row.requestedBy,
        );
        if (approvals.length < approvers - 1) return 'pending';
        await stores.lawful.setStatus(id, 'approved', now);
        return 'approved';
      });
      if (outcome === 'rejected' && row.holdId) {
        await identity.releaseLegalHold(row.holdId, staff.id).catch(() => {});
      }
      if (outcome === 'approved') {
        const names = await read(async (stores) => {
          const ds = await stores.lawful.decisionsOf([id]);
          const map = await stores.staff.namesOf([
            row.requestedBy,
            ...ds.map((/** @type {any} */ d) => d.adminId),
          ]);
          return [...new Set([...map.values()])];
        });
        const expiresAt = new Date(now.getTime() + ttlHours * HOUR_MS);
        const disclosureId = newId();
        const watermark =
          `Vouch lawful disclosure ${id} to ${row.authority} (ref ${row.reference}). ` +
          `Approved by ${names.join(', ')}. Generated ${now.toISOString()}, valid until ` +
          `${expiresAt.toISOString()}. Confidential: for the named authority only.`;
        const json = JSON.stringify(await buildPackage(row, watermark.slice(0, 500), staff.id));
        await uow.run(async ({ stores }) => {
          await stores.lawful.insertDisclosure({
            id: disclosureId,
            requestId: id,
            watermark: watermark.slice(0, 500),
            sha256: sha256(json),
            packageEnc: pii.seal(json, aad(disclosureId)),
            at: now,
            expiresAt,
          });
          await auditIn(stores, trail, {
            action: 'lawful.disclosed',
            targetType: 'lawful_request',
            targetId: id,
          });
        });
      }
      return viewOf(await read((stores) => stores.lawful.find(id)));
    },
  );

  const getLawfulPackage = action(
    'getLawfulPackage',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, /** @type {any} */ _staff, /** @type {any} */ trail) => {
      const pkg = await read((stores) => stores.lawful.packageOf(id, clock.now()));
      if (!pkg) {
        throw new ServiceError('NOT_FOUND', {
          message: 'No package: the request is not approved, or the package has expired.',
        });
      }
      await uow.run(({ stores }) =>
        auditIn(stores, trail, {
          action: 'lawful.downloaded',
          targetType: 'lawful_request',
          targetId: id,
        }),
      );
      return {
        watermark: pkg.watermark,
        expiresAt: pkg.expiresAt.toISOString(),
        package: JSON.parse(pii.open(pkg.packageEnc, aad(pkg.id)).toString('utf8')),
      };
    },
  );

  const closeLawfulRequest = action(
    'closeLawfulRequest',
    'admin',
    /** @param {{ id: string, note: string }} input */
    async ({ id }, /** @type {any} */ staff, /** @type {any} */ trail) => {
      const row = await read((stores) => stores.lawful.find(id));
      if (!row) throw new ServiceError('NOT_FOUND');
      if (row.status === 'closed') throw new ServiceError('CONFLICT');
      await uow.run(async ({ stores }) => {
        await stores.lawful.setStatus(id, 'closed', clock.now());
        await auditIn(stores, trail, {
          action: 'lawful.closed',
          targetType: 'lawful_request',
          targetId: id,
        });
      });
      if (row.holdId) await identity.releaseLegalHold(row.holdId, staff.id).catch(() => {});
      return viewOf(await read((stores) => stores.lawful.find(id)));
    },
  );

  /** Expired packages go (the disclosure record stays). */
  const purgeExpiredPackages = () =>
    uow.run(({ stores }) => stores.lawful.purgePackages(clock.now()));

  return {
    createLawfulRequest,
    listLawfulRequests,
    decideLawfulRequest,
    getLawfulPackage,
    closeLawfulRequest,
    purgeExpiredPackages,
  };
}
