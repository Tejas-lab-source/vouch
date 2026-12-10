// @ts-check
import {
  EVENT_PAYMENT_NOTICE,
  hostApproved,
  MAX_UPLOAD_BYTES,
  ServiceError,
} from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { hostMayHost, parseEmergency } from '../domain/rules.js';
import { AAD } from './common.js';

const DAY_MS = 86_400_000;

/**
 * The image type of a document from its first bytes (uploads accept JPEG, PNG and WebP only).
 * @param {Buffer} bytes @returns {'image/jpeg' | 'image/png' | 'image/webp'}
 */
function sniffImage(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Host applications, eligibility, the config and settings (Phase 23, ADRs 0104, 0105).
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 * @param {ReturnType<typeof import('./events.js').makeEvents>} events
 */
export function makeHosts(deps, common, events) {
  const { useCase, uow, read, safety, pii, clock, newId, settings } = deps;
  const { gate } = common;

  /**
   * What a person needs before applying (ADR 0105). Never reveals other people's data: only
   * which of the person's own requirements are missing.
   * @param {string} userId
   */
  async function eligibilityOf(userId) {
    const now = clock.now();
    const since = new Date(now.getTime() - settings.goodStandingDays * DAY_MS);
    const [user, face, upheld, banned, restricted] = await Promise.all([
      read((/** @type {any} */ s) => s.views.user(userId)),
      read((/** @type {any} */ s) => s.views.facePassed(userId)),
      read((/** @type {any} */ s) => s.views.upheldAgainst(userId, since)),
      safety.bannedAmong([userId]),
      Promise.all(
        ['radar', 'gossip', 'search', 'events_host'].map((f) =>
          safety.restrictions.restrictedAmong([userId], f),
        ),
      ),
    ]);
    const ageDays = user ? Math.floor((now.getTime() - user.createdAt.getTime()) / DAY_MS) : 0;
    const goodStanding =
      banned.size === 0 && upheld === 0 && restricted.every((r) => r.length === 0);
    /** @type {('verified' | 'face' | 'phone' | 'account_age' | 'good_standing')[]} */
    const missing = [];
    if (!user?.active) missing.push('verified');
    if (!face) missing.push('face');
    if (!user?.phoneVerified) missing.push('phone');
    if (ageDays < settings.minAccountAgeDays) missing.push('account_age');
    if (!goodStanding) missing.push('good_standing');
    return {
      eligible: missing.length === 0,
      missing,
      facts: {
        verified: Boolean(user?.active),
        face,
        phone: Boolean(user?.phoneVerified),
        accountAgeDays: ageDays,
        goodStanding,
      },
    };
  }

  /** @param {any} a */
  const applicationView = (a) =>
    a
      ? {
          applicationId: a.id,
          hostType: a.hostType,
          status: a.status,
          decisionReason: a.decisionReason ?? null,
          createdAt: a.createdAt.toISOString(),
          decidedAt: a.decidedAt?.toISOString() ?? null,
        }
      : null;

  const getHost = useCase('events.getHost', async (_input, ctx) => {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await deps.identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const f = await common.flagsFor(user);
    const [host, application, elig, restricted] = await Promise.all([
      read((/** @type {any} */ s) => s.hosts.find(userId)),
      read((/** @type {any} */ s) => s.applications.latestOf(userId)),
      eligibilityOf(userId),
      safety.restrictions.restrictedAmong([userId], 'events_host'),
    ]);
    const facts = host
      ? await read((/** @type {any} */ s) => s.hosts.ratingFacts(userId))
      : { hosted: 0 };
    const decided = host ? await read((/** @type {any} */ s) => s.hosts.decidedCount(userId)) : 0;
    return {
      enabled: f.v1,
      isHost: Boolean(host),
      hostType: host?.hostType ?? null,
      paused: Boolean(host?.pausedAt) || restricted.length > 0,
      categories: host?.categories ?? [],
      eventsHosted: facts.hosted,
      onProbation: host ? decided < settings.probationEvents : true,
      application: applicationView(application),
      eligibility: { eligible: elig.eligible, missing: elig.missing },
      agreementVersion: settings.agreementVersion,
    };
  });

  const apply = useCase(
    'events.applyAsHost',
    /** @param {any} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      if (input.agreementVersion !== settings.agreementVersion) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Read and accept the current Host Agreement.',
        });
      }
      const restricted = await safety.restrictions.restrictedAmong([user.id], 'events_host');
      if (restricted.length > 0) throw new ServiceError('FEATURE_RESTRICTED');
      const [host, open] = await Promise.all([
        read((/** @type {any} */ s) => s.hosts.find(user.id)),
        read((/** @type {any} */ s) => s.applications.latestOf(user.id)),
      ]);
      if (host || (open && ['pending', 'needs_info'].includes(open.status)))
        throw new ServiceError('CONFLICT');
      const elig = await eligibilityOf(user.id);
      if (!elig.eligible) {
        throw new ServiceError('EVENT_HOST_INELIGIBLE', { details: { missing: elig.missing } });
      }
      const documentUploadId = input.organisation?.documentUploadId;
      if (documentUploadId && input.hostType !== 'verified_organiser') {
        throw new ServiceError('VALIDATION_FAILED', {
          message: 'Only a Verified Organiser adds a document.',
        });
      }
      // Categories must exist, be in an open tier and be hostable by this host type.
      const cats = await read((/** @type {any} */ s) => s.categories.list());
      const byKey = new Map(cats.map((/** @type {any} */ c) => [c.key, c]));
      for (const key of input.categories) {
        const c = /** @type {any} */ (byKey.get(key));
        if (!c?.enabled || !common.tierOn(user, c.tier)) throw new ServiceError('NOT_FOUND');
        if (!hostMayHost({ tier: c.tier, hostType: input.hostType }))
          throw new ServiceError('FORBIDDEN');
      }
      const at = clock.now();
      const id = newId();
      const org = input.organisation;
      // The document is read once from the private upload, sealed and written to private
      // storage; the upload itself is deleted by media (ADR 0040 pattern, never processed).
      let documentKey = null;
      if (documentUploadId) {
        const bytes = await deps.media.takeProof(documentUploadId, user.id, 'event_organiser_doc');
        if (!bytes) throw new ServiceError('UPLOAD_NOT_UPLOADED');
        documentKey = `verification/event-organiser/${id}.enc`;
        await deps.media.privateObjects.write(documentKey, pii.seal(bytes, AAD.document(id)));
      }
      await uow.run(async ({ stores }) => {
        await stores.applications.insert({
          id,
          userId: user.id,
          hostType: input.hostType,
          bio: input.bio,
          categories: input.categories,
          agreementVersion: input.agreementVersion,
          agreementAcceptedAt: at,
          orgName: org?.name ?? null,
          orgContactSealed: org ? pii.seal(org.contact, AAD.contact(id)) : null,
          orgRegistrationSealed: org?.registration
            ? pii.seal(org.registration, AAD.registration(id))
            : null,
          documentKey,
          createdAt: at,
        });
      });
      deps.metrics.count('vouch_events_host_applications_total', 'Host applications.', {
        type: input.hostType,
      });
      const row = await read((/** @type {any} */ s) => s.applications.find(id));
      return applicationView(row);
    },
  );

  /**
   * An upload for an event cover (an active host) or an organiser document (someone who may
   * apply). Media checks the size and type, and caps open uploads per purpose.
   */
  const createUpload = useCase(
    'events.createUpload',
    /** @param {{ purpose: 'event_cover' | 'event_organiser_doc', file: { contentType: any, sizeBytes: number } }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      if (input.purpose === 'event_cover') {
        await events.requireHost(user.id);
      } else {
        const restricted = await safety.restrictions.restrictedAmong([user.id], 'events_host');
        if (restricted.length > 0) throw new ServiceError('FEATURE_RESTRICTED');
        const elig = await eligibilityOf(user.id);
        if (!elig.eligible) {
          throw new ServiceError('EVENT_HOST_INELIGIBLE', { details: { missing: elig.missing } });
        }
      }
      return deps.media.createUpload({
        userId: user.id,
        purpose: input.purpose,
        contentType: input.file.contentType,
        sizeBytes: input.file.sizeBytes,
      });
    },
  );

  const config = useCase('events.config', async (_input, ctx) => {
    const user = await gate(ctx);
    const [cats, cityMap, row] = await Promise.all([
      read((/** @type {any} */ s) => s.categories.list()),
      read((/** @type {any} */ s) => s.views.cityOfCollege([user.collegeId])),
      read((/** @type {any} */ s) => s.settings.find(user.id)),
    ]);
    const city = cityMap.get(user.collegeId) ?? null;
    const localities = await read((/** @type {any} */ s) =>
      s.localities.list({ enabledOnly: true, limit: 500 }),
    );
    // The viewer's city first.
    localities.sort(
      (/** @type {any} */ a, /** @type {any} */ b) =>
        Number(b.city === city) - Number(a.city === city) ||
        a.city.localeCompare(b.city) ||
        a.name.localeCompare(b.name),
    );
    const host = await read((/** @type {any} */ s) => s.hosts.find(user.id));
    return {
      enabled: true,
      privateVenues: user.flags.privateVenues,
      trips: user.flags.trips,
      // A category of a tier whose flag is off is not listed at all.
      categories: cats
        .filter((/** @type {any} */ c) => c.enabled && common.tierOn(user, c.tier))
        .map((/** @type {any} */ c) => ({
          key: c.key,
          label: c.label,
          emoji: c.emoji,
          tier: c.tier,
          available: host ? hostMayHost({ tier: c.tier, hostType: host.hostType }) : true,
        })),
      localities: localities.map((/** @type {any} */ l) => ({
        id: l.id,
        city: l.city,
        name: l.name,
      })),
      defaultCity: city,
      emergency: parseEmergency(settings.emergencyNumbers),
      paymentNotice: EVENT_PAYMENT_NOTICE,
      hideFromFeed: row?.hideFromFeed ?? false,
      limits: {
        titleMax: 80,
        descriptionMax: 1500,
        rulesMax: 600,
        capacityMax: 500,
        ratingDays: settings.ratingDays,
        addressRevealHours: settings.addressRevealHours,
      },
    };
  });

  const getSettings = useCase('events.getSettings', async (_input, ctx) => {
    const user = await gate(ctx);
    return settingsView(user.id);
  });

  /** @param {string} userId */
  async function settingsView(userId) {
    const row = await read((/** @type {any} */ s) => s.settings.find(userId));
    let trustedContact = null;
    if (row?.trustedContactSealed) {
      trustedContact = JSON.parse(
        pii.open(row.trustedContactSealed, AAD.trusted(userId)).toString('utf8'),
      );
    }
    return { hideFromFeed: row?.hideFromFeed ?? false, trustedContact };
  }

  const putSettings = useCase(
    'events.putSettings',
    /** @param {{ hideFromFeed: boolean, trustedContact: { name: string, contact: string } | null }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const sealed = input.trustedContact
        ? pii.seal(JSON.stringify(input.trustedContact), AAD.trusted(user.id))
        : null;
      await uow.run(({ stores }) =>
        stores.settings.put(user.id, input.hideFromFeed, sealed, clock.now()),
      );
      return settingsView(user.id);
    },
  );

  // --- Admin: the host application queue ---------------------------------------------------

  /** @param {any} a */
  async function adminView(a) {
    const [pub, elig] = await Promise.all([common.publicIds([a.userId]), eligibilityOf(a.userId)]);
    return {
      applicationId: a.id,
      userId: pub.get(a.userId) ?? '',
      hostType: a.hostType,
      status: a.status,
      bio: a.bio,
      categories: a.categories,
      agreementVersion: a.agreementVersion,
      organisation: a.orgName
        ? {
            name: a.orgName,
            contact: a.orgContactSealed
              ? pii.open(a.orgContactSealed, AAD.contact(a.id)).toString('utf8')
              : '',
            registration: a.orgRegistrationSealed
              ? pii.open(a.orgRegistrationSealed, AAD.registration(a.id)).toString('utf8')
              : null,
            hasDocument: Boolean(a.documentKey),
          }
        : null,
      eligibility: elig.facts,
      createdAt: a.createdAt.toISOString(),
      decidedAt: a.decidedAt?.toISOString() ?? null,
      decisionReason: a.decisionReason ?? null,
    };
  }

  const admin = {
    /**
     * An organiser document, decrypted for staff. Each view is logged (`event_host_review`) and
     * audited in one transaction; the bytes are never served from a public URL.
     * @param {{ id: string, staffId: string, trail: any }} input
     */
    async document({ id, staffId, trail }) {
      const a = await read((/** @type {any} */ s) => s.applications.find(id));
      if (!a) throw new ServiceError('NOT_FOUND');
      const bytes = a.documentKey
        ? pii.open(
            await deps.media.privateObjects.read(a.documentKey, 2 * MAX_UPLOAD_BYTES),
            AAD.document(a.id),
          )
        : null;
      await uow.run(async ({ stores, emit }) => {
        if (bytes) {
          await stores.pii.log({
            subjectId: a.userId,
            kind: 'event.organiser_document',
            purpose: 'event_host_review',
            actorId: staffId,
            reference: a.id,
            at: clock.now(),
          });
        }
        await recordAudit(emit, trail, {
          action: 'events.host_application.document_viewed',
          targetType: 'host_application',
          targetId: a.id,
          details: { present: Boolean(bytes) },
        });
      });
      return {
        document: bytes
          ? { contentType: sniffImage(bytes), base64: bytes.toString('base64') }
          : null,
      };
    },
    /** @param {{ status: string, cursor?: string, limit: number }} q */
    async list(q) {
      const rows = await read((/** @type {any} */ s) =>
        s.applications.list({ status: q.status, afterId: q.cursor, limit: q.limit + 1 }),
      );
      const page = rows.slice(0, q.limit);
      return {
        items: await Promise.all(page.map(adminView)),
        nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
    /**
     * @param {{ id: string, decision: 'approve' | 'decline' | 'needs_info', reason?: string, staffId: string, trail: any }} input
     */
    async decide(input) {
      const at = clock.now();
      const row = await uow.run(async ({ stores, emit }) => {
        const a = await stores.applications.findForUpdate(input.id);
        if (!a) throw new ServiceError('NOT_FOUND');
        if (!['pending', 'needs_info'].includes(a.status)) throw new ServiceError('CONFLICT');
        const status =
          input.decision === 'approve'
            ? 'approved'
            : input.decision === 'decline'
              ? 'declined'
              : 'needs_info';
        await stores.applications.decide(a.id, {
          status,
          reason: input.reason ?? null,
          by: input.staffId,
          at,
        });
        // The organiser document is kept only while it is needed for the decision.
        if (status !== 'needs_info') {
          await stores.applications.setDocumentPurge(
            a.id,
            new Date(at.getTime() + settings.documentRetentionDays * DAY_MS),
          );
        }
        if (status === 'approved') {
          await stores.hosts.upsert(
            {
              userId: a.userId,
              hostType: a.hostType,
              bio: a.bio,
              categories: a.categories,
              agreementVersion: a.agreementVersion,
              orgName: a.orgName,
            },
            at,
          );
          await emit(hostApproved, {
            userId: a.userId,
            hostType: a.hostType,
            at: at.toISOString(),
          });
        }
        await recordAudit(emit, input.trail, {
          action: `events.host_application.${status}`,
          targetType: 'host_application',
          targetId: a.id,
          details: { hostType: a.hostType },
        });
        return { ...(await stores.applications.find(a.id)) };
      });
      await events.notify(row.userId, 'host_decided', row.id, row.id);
      deps.metrics.count('vouch_events_host_decisions_total', 'Host decisions.', {
        status: row.status,
      });
      return adminView(row);
    },
  };

  return {
    eligibilityOf,
    getHost,
    apply,
    createUpload,
    config,
    getSettings,
    putSettings,
    settingsView,
    admin,
  };
}
