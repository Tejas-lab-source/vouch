// @ts-check
import {
  clubAccessDecided,
  clubGrantEnded,
  clubGrantExpiring,
  ServiceError,
} from '@vouch/contracts';
import { checkFeedLink, checkFeedText } from '../domain/text.js';
import { recordAudit } from '../../../platform/uow.js';
import {
  addMonths,
  categoryInput,
  memberRights,
  normaliseClubName,
  shownCategory,
  shownStatus,
  VOUCH_CLUB_ID,
} from '../domain/rules.js';

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
/** Shown to staff for a claim that came without a link (Phase 26). */
export const CLAIM_NO_LINK = 'https://vouch.invalid/claim';

/** AADs bind each sealed value to its request (ADR 0030). */
export const AAD = Object.freeze({
  proof: (/** @type {string} */ requestId) => `clubs.proof:${requestId}`,
  coordinator: (/** @type {string} */ requestId) => `clubs.coordinator:${requestId}`,
});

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
 * Club access (Phase 15B, ADR 0043). Who may ask, the request with its sealed proof and
 * faculty coordinator, the staff decision (which creates a new club), grants and every way a
 * grant ends: graduation, ban, deletion, 12 months, renewal and admin revoke. Posters are
 * normal users with a grant; staff accounts are never involved.
 * @param {any} deps
 * @param {ReturnType<typeof import('./common.js').makeCommon>} common
 */
export function makeAccess(deps, common) {
  const { uow, read, identity, media, pii, clock, rateLimiter, settings, logger } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const newId = /** @type {() => string} */ (deps.newId);
  const {
    viewer,
    eligibility,
    collegesOf,
    clubSummary,
    shown,
    visible,
    staffView,
    readable,
    clubByRef,
  } = common;

  // --- user side ----------------------------------------------------------------------------

  const listClubs = useCase(
    'clubs.listClubs',
    /** @param {{ cursor?: string, limit: number, q?: string }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      const after = input.cursor ? Buffer.from(input.cursor, 'base64url').toString() : null;
      const q = input.q ? normaliseClubName(input.q) : null;
      const rows = await read((/** @type {any} */ stores) =>
        stores.clubs.listForCollege({
          collegeId: me.collegeId,
          q,
          after,
          limit: input.limit + 1,
        }),
      );
      const page = rows.slice(0, input.limit);
      const colleges = await collegesOf([me.collegeId]);
      const last = page.at(-1);
      return {
        items: page.map((/** @type {any} */ c) => clubSummary(c, colleges, me)),
        nextCursor:
          rows.length > input.limit && last
            ? Buffer.from(last.nameNormalised).toString('base64url')
            : null,
      };
    },
  );

  const getClub = useCase(
    'clubs.getClub',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const me = await viewer(ctx);
      // Phase 26: an id or (with clubs.v1) a slug; unclaimed pages are readable with clubs.v1.
      const club = await clubByRef(input.id, me);
      if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
      return clubView(club, me);
    },
  );

  /**
   * The club page view; with clubs.v1 on it carries the Phase 26 page details. Never names a
   * member. @param {any} club @param {any} me
   */
  async function clubView(club, me) {
    const [colleges, muted, following, notify, followerCount, grant] = await Promise.all([
      collegesOf([club.collegeId]),
      read((/** @type {any} */ stores) => stores.mutes?.has(me.id, club.id) ?? false),
      read((/** @type {any} */ stores) => stores.follows?.has(me.id, club.id) ?? false),
      me.clubsV1
        ? read((/** @type {any} */ stores) => stores.follows.notifyOf(me.id, club.id))
        : null,
      read((/** @type {any} */ stores) => stores.follows?.count(club.id) ?? 0),
      me.clubsV1
        ? read((/** @type {any} */ stores) => stores.grants.activeOf(me.id, club.id))
        : null,
    ]);
    return {
      ...clubSummary(club, colleges, me),
      about: club.about,
      instagram: shown(club.instagramUrl),
      website: shown(club.websiteUrl),
      muted: Boolean(muted),
      // Phase 25 (ADR 0124): a count, never who.
      following: Boolean(following),
      followerCount: Number(followerCount),
      ...(me.clubsV1
        ? {
            page: {
              slug: club.slug,
              status: club.status === 'active' ? 'active' : 'unclaimed',
              verified: club.status === 'active',
              cover:
                club.coverKey400 && club.coverKey1080
                  ? {
                      w400: media.photoUrl(club.coverKey400),
                      w1080: media.photoUrl(club.coverKey1080),
                    }
                  : null,
              recruiting: Boolean(club.recruiting),
              howToJoin: club.howToJoin ?? null,
              foundedYear: club.foundedYear ?? null,
              postCount: Number(club.postCount ?? 0),
              notify: Boolean(notify),
              myRole: grant?.role ?? null,
              // Phase 26 follow-up: only the club's admins learn that a new image is waiting.
              ...(grant && memberRights(grant.role).editPage
                ? {
                    pendingImages: {
                      logo: Boolean(club.pendingLogoUploadId),
                      cover: Boolean(club.pendingCoverUploadId),
                    },
                  }
                : {}),
              faculty: club.facultyName
                ? {
                    name: club.facultyName,
                    department: club.facultyDept ?? null,
                    verified: Boolean(club.facultyVerified),
                  }
                : null,
            },
          }
        : {}),
    };
  }

  /** @param {any} ctx */
  async function eligibleRequester(ctx) {
    const me = await viewer(ctx);
    const state = await eligibility(me.id);
    if (state !== 'ok') {
      throw new ServiceError('FORBIDDEN', {
        message:
          state === 'graduation_lapsed'
            ? 'Club access is for current students. Confirm your graduation year first.'
            : 'Your account cannot ask for club access right now.',
      });
    }
    return me;
  }

  const createClubAccessUpload = useCase(
    'clubs.createClubAccessUpload',
    /** @param {{ purpose: 'club_proof' | 'club_logo', file: { contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number } }} input */
    async (input, ctx) => {
      const me = await eligibleRequester(ctx);
      return media.createUpload({
        userId: me.id,
        purpose: input.purpose,
        contentType: input.file.contentType,
        sizeBytes: input.file.sizeBytes,
      });
    },
  );

  /** @param {string} link */
  const httpsLink = (link) => {
    const checked = checkFeedLink(link, { shorteners: settings.shorteners });
    if (!checked.ok) throw new ServiceError('LINK_NOT_ALLOWED');
    return checked.url;
  };

  /**
   * Reads the proof once from media and stores it sealed (never processed or published).
   * @param {string} uploadId @param {string} userId @param {string} requestId
   */
  async function sealProof(uploadId, userId, requestId) {
    const bytes = await media.takeProof(uploadId, userId);
    if (!bytes) {
      throw new ServiceError('UPLOAD_NOT_UPLOADED', { message: 'Upload the proof first.' });
    }
    const key = `verification/club-proof/${requestId}.enc`;
    await media.privateObjects.write(key, pii.seal(bytes, AAD.proof(requestId)));
    return key;
  }

  const requestClubAccess = useCase(
    'clubs.requestClubAccess',
    /** @param {any} input */
    async (input, ctx) => {
      const ip = ctx.ip ?? 'unknown';
      await rateLimiter.hit(
        [
          { key: `clubs:requests:ip:${ip}`, max: 20, windowMs: HOUR_MS },
          {
            key: `clubs:requests:user:${ctx.actor?.userId}`,
            max: settings.requestsPerDay,
            windowMs: DAY_MS,
          },
        ],
        { failClosed: true },
      );
      if (!(await identity.verifyCaptcha(input.turnstileToken, ip))) {
        throw new ServiceError('CAPTCHA_FAILED');
      }
      const me = await eligibleRequester(ctx);
      if (input.guidelinesVersion !== settings.guidelinesVersion) {
        throw new ServiceError('CONFLICT', {
          message: 'The club posting guidelines changed. Read and accept the current version.',
        });
      }
      const clubLink = input.clubLink ? httpsLink(input.clubLink) : null;
      if (await read((/** @type {any} */ stores) => stores.requests.openFor(me.id))) {
        throw new ServiceError('CLUB_REQUEST_OPEN');
      }

      /** @type {Record<string, unknown>} */
      let target = {};
      let kind = 'new';
      if (input.clubId) {
        const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.clubId));
        // Phase 26 (stage E): a request for an unclaimed page is a claim (clubs.v1 on).
        const claim =
          Boolean(me.clubsV1) && club?.status === 'unclaimed' && !club.disabledAt && !club.official;
        if ((!claim && !visible(club)) || club.id === VOUCH_CLUB_ID) {
          throw new ServiceError('NOT_FOUND');
        }
        if (claim) {
          if (club.campusId && club.campusId !== (me.campusId ?? null)) {
            throw new ServiceError('FORBIDDEN', {
              message: 'Only students of this campus can claim this page.',
              details: { reason: 'other_campus' },
            });
          }
          // Owner: a claim needs its proof image; the club link is optional.
          if (!input.proofUploadId) {
            throw new ServiceError('VALIDATION_FAILED', {
              message: 'Add a photo that proves you run this club.',
              details: { field: 'proofUploadId' },
            });
          }
          kind = 'claim';
        } else if (!clubLink) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: "Add the club's Instagram or website.",
            details: { field: 'clubLink' },
          });
        }
        // Server-enforced: only students of the club's college.
        if (club.collegeId !== me.collegeId) throw new ServiceError('CLUB_WRONG_COLLEGE');
        if (await read((/** @type {any} */ stores) => stores.grants.activeOf(me.id, club.id))) {
          throw new ServiceError('CONFLICT', { message: 'You can already post for this club.' });
        }
        const active = await read((/** @type {any} */ stores) =>
          stores.grants.activeCount(club.id),
        );
        if (active >= settings.maxPosters) throw new ServiceError('CLUB_POSTERS_FULL');
        target = { clubId: club.id };
      } else {
        const proposed = input.proposed;
        const text = checkFeedText(`${proposed.name}\n${proposed.about ?? ''}`, {
          shorteners: settings.shorteners,
          blockedTerms: settings.blockedTerms,
        });
        if (text.errors.length > 0) throw new ServiceError('LINK_NOT_ALLOWED');
        const normalised = normaliseClubName(proposed.name);
        if (
          await read((/** @type {any} */ stores) =>
            stores.clubs.findByName(me.collegeId, normalised),
          )
        ) {
          throw new ServiceError('CONFLICT', {
            message: 'This club already exists at your college: choose it from the list.',
          });
        }
        if (proposed.logoUploadId) {
          const logo = await media.uploadOf(proposed.logoUploadId);
          if (!logo || logo.userId !== me.id || logo.purpose !== 'club_logo') {
            throw new ServiceError('NOT_FOUND', { message: 'Upload the logo first.' });
          }
        }
        target = {
          proposedName: proposed.name,
          proposedCategory: proposed.category,
          proposedAbout: proposed.about ?? '',
          proposedLogoUploadId: proposed.logoUploadId ?? null,
        };
      }

      const id = newId();
      const at = clock.now();
      const proofKey = input.proofUploadId ? await sealProof(input.proofUploadId, me.id, id) : null;
      const coordinatorEnc = pii.seal(
        Buffer.from(JSON.stringify({ name: input.coordinatorName, email: input.coordinatorEmail })),
        AAD.coordinator(id),
      );
      const inserted = await uow.run(async (/** @type {any} */ { stores }) => {
        const ok = await stores.requests.insert({
          id,
          userId: me.id,
          collegeId: me.collegeId,
          kind,
          ...target,
          roleInClub: input.roleInClub,
          clubLink,
          note: input.note?.trim() ? input.note.trim() : null,
          coordinatorEnc,
          proofKey,
          guidelinesVersion: input.guidelinesVersion,
          at,
        });
        if (ok) await stores.guidelines.accept(me.id, input.guidelinesVersion, at);
        return ok;
      });
      if (!inserted) {
        if (proofKey) await media.privateObjects.remove([proofKey]);
        throw new ServiceError('CLUB_REQUEST_OPEN');
      }
      const row = await read((/** @type {any} */ stores) => stores.requests.find(id));
      return requestView({ ...row, clubName: null });
    },
  );

  /** @param {any} r */
  const requestView = (r) => ({
    requestId: r.id,
    kind: r.kind,
    status: r.status,
    club: { clubId: r.clubId ?? null, name: r.clubName ?? r.proposedName ?? '' },
    decisionReason: r.decisionReason ?? null,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  });

  /** @param {any} grant @param {Date} now */
  const renewable = (grant, now) =>
    grant.expiresAt.getTime() - now.getTime() <= settings.reminderDays * DAY_MS;

  const getMyClubAccess = useCase('clubs.getMyClubAccess', async (_input, ctx) => {
    const me = await viewer(ctx);
    const [requests, grants] = await read(async (/** @type {any} */ stores) => [
      await stores.requests.ofUser(me.id),
      await stores.grants.activeFor(me.id),
    ]);
    const clubs = await read((/** @type {any} */ stores) =>
      stores.clubs.byIds(grants.map((/** @type {any} */ g) => g.clubId)),
    );
    const byId = new Map(clubs.map((/** @type {any} */ c) => [c.id, c]));
    const colleges = await collegesOf(clubs.map((/** @type {any} */ c) => c.collegeId));
    const now = clock.now();
    return {
      requests: requests.map(requestView),
      grants: grants
        .filter((/** @type {any} */ g) => byId.has(g.clubId))
        .map((/** @type {any} */ g) => ({
          grantId: g.id,
          club: clubSummary(byId.get(g.clubId), colleges, me),
          expiresAt: g.expiresAt.toISOString(),
          renewable: renewable(g, now),
          ...(me.clubsV1 ? { role: g.role ?? 'admin' } : {}),
        })),
      guidelinesVersion: settings.guidelinesVersion,
      eligible: await eligibility(me.id),
    };
  });

  const renewClubAccess = useCase(
    'clubs.renewClubAccess',
    /** @param {{ grantId: string, roleInClub: string, guidelinesVersion: string }} input */
    async (input, ctx) => {
      const me = await eligibleRequester(ctx);
      const grant = await read((/** @type {any} */ stores) => stores.grants.find(input.grantId));
      if (!grant || grant.userId !== me.id || grant.endedAt) throw new ServiceError('NOT_FOUND');
      if (!renewable(grant, clock.now())) {
        throw new ServiceError('CONFLICT', {
          message: 'You can renew in the last 30 days before your club access ends.',
        });
      }
      if (input.guidelinesVersion !== settings.guidelinesVersion) {
        throw new ServiceError('CONFLICT', {
          message: 'The club posting guidelines changed. Read and accept the current version.',
        });
      }
      const previous = grant.requestId
        ? await read((/** @type {any} */ stores) => stores.requests.find(grant.requestId))
        : null;
      const id = newId();
      const at = clock.now();
      const inserted = await uow.run(async (/** @type {any} */ { stores }) => {
        const ok = await stores.requests.insert({
          id,
          userId: me.id,
          collegeId: me.collegeId,
          kind: 'renewal',
          clubId: grant.clubId,
          roleInClub: input.roleInClub,
          clubLink: previous?.clubLink ?? 'https://vouch.invalid/renewal',
          guidelinesVersion: input.guidelinesVersion,
          at,
        });
        if (ok) await stores.guidelines.accept(me.id, input.guidelinesVersion, at);
        return ok;
      });
      if (!inserted) throw new ServiceError('CLUB_REQUEST_OPEN');
      const club = await read((/** @type {any} */ stores) => stores.clubs.find(grant.clubId));
      const row = await read((/** @type {any} */ stores) => stores.requests.find(id));
      return requestView({ ...row, clubName: club?.name ?? null });
    },
  );

  // --- staff side ---------------------------------------------------------------------------

  /** @param {readonly string[]} ids */
  async function publicIdsOf(ids) {
    const users = ids.length > 0 ? await identity.getUsersByIds([...new Set(ids)]) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? 'erased-account-0000';
  }

  /** @param {any} r @param {(id: string) => string} pub @param {Map<string, any>} colleges */
  async function adminRequestView(r, pub, colleges) {
    const words = r.proposedName ? normaliseClubName(r.proposedName).split(' ') : [];
    const similar = r.proposedName
      ? await read((/** @type {any} */ stores) => stores.clubs.similar(r.collegeId, words))
      : [];
    return {
      requestId: r.id,
      userId: pub(r.userId),
      collegeName: colleges.get(r.collegeId)?.name ?? null,
      kind: r.kind,
      club: r.clubId ? { clubId: r.clubId, name: r.clubName ?? '' } : null,
      proposed: r.proposedName
        ? {
            name: r.proposedName,
            category: r.proposedCategory,
            about: r.proposedAbout ?? '',
            similarClubs: similar.map((/** @type {any} */ c) => c.name),
          }
        : null,
      roleInClub: r.roleInClub,
      // A claim may come without a link; the v1 admin shape always has one (as renewals do).
      clubLink: shown(r.clubLink ?? CLAIM_NO_LINK) ?? {
        url: r.clubLink ?? CLAIM_NO_LINK,
        host: '',
      },
      note: r.note ?? null,
      hasProof: Boolean(r.proofKey),
      hasCoordinator: Boolean(r.coordinatorEnc),
      guidelinesVersion: r.guidelinesVersion,
      status: r.status,
      decisionReason: r.decisionReason ?? null,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
    };
  }

  /** @param {{ status: string, cursor?: string, limit: number }} q */
  async function listClubRequests({ status, cursor, limit }) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.requests.list({ status, after: decode(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ r) => r.userId));
    const colleges = await collegesOf(page.map((/** @type {any} */ r) => r.collegeId));
    const last = page.at(-1);
    return {
      items: await Promise.all(
        page.map((/** @type {any} */ r) => adminRequestView(r, pub, colleges)),
      ),
      nextCursor:
        rows.length > limit && last ? cursorOf({ at: last.createdAt, id: last.id }) : null,
    };
  }

  /**
   * The coordinator and proof, decrypted for staff, logged and audited in one transaction.
   * @param {string} id @param {string} staffId @param {any} trail
   */
  async function clubRequestEvidence(id, staffId, trail = null) {
    const r = await read((/** @type {any} */ stores) => stores.requests.find(id));
    if (!r) throw new ServiceError('NOT_FOUND');
    const at = clock.now();
    const coordinator = r.coordinatorEnc
      ? JSON.parse(pii.open(r.coordinatorEnc, AAD.coordinator(r.id)).toString('utf8'))
      : null;
    const proofBytes = r.proofKey
      ? pii.open(
          await media.privateObjects.read(r.proofKey, settings.uploadMaxBytes * 2),
          AAD.proof(r.id),
        )
      : null;
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      for (const kind of [
        ...(coordinator ? ['club.coordinator'] : []),
        ...(proofBytes ? ['club.proof'] : []),
      ]) {
        await stores.pii.log({
          subjectId: r.userId,
          kind,
          purpose: 'club_review',
          actorType: 'staff',
          actorId: staffId,
          reference: r.id,
          at,
        });
      }
      await recordAudit(emit, trail, {
        action: 'club.request_evidence_viewed',
        targetType: 'club_request',
        targetId: r.id,
      });
    });
    return {
      coordinator: coordinator ? { name: coordinator.name, email: coordinator.email } : null,
      proof: proofBytes
        ? { contentType: sniff(proofBytes), base64: proofBytes.toString('base64') }
        : null,
    };
  }

  /**
   * Approves (creates the club when it is new; starts a grant) or rejects, with a reason the
   * requester sees. The requester must still be eligible, and the club must have room.
   * @param {string} id @param {{ decision: 'approve' | 'reject', reason: string }} input
   * @param {string} staffId @param {any} trail
   */
  async function decideClubRequest(id, input, staffId, trail = null) {
    const pending = await read((/** @type {any} */ stores) => stores.requests.find(id));
    if (!pending) throw new ServiceError('NOT_FOUND');
    if (pending.status !== 'pending') throw new ServiceError('CONFLICT');
    if (input.decision === 'approve' && (await eligibility(pending.userId)) !== 'ok') {
      throw new ServiceError('CONFLICT', {
        message: 'The requester is no longer eligible (account or graduation).',
      });
    }
    const at = clock.now();
    const purgeAfter = new Date(at.getTime() + settings.proofRetentionDays * DAY_MS);
    const outcome = await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const r = await stores.requests.findForUpdate(id);
      if (!r || r.status !== 'pending') throw new ServiceError('CONFLICT');
      let clubId = r.clubId;
      let clubName = r.proposedName ?? '';
      if (input.decision === 'approve') {
        if (!clubId) {
          clubId = newId();
          const normalised = normaliseClubName(r.proposedName);
          if (await stores.clubs.findByName(r.collegeId, normalised)) {
            throw new ServiceError('CONFLICT', { message: 'A club with this name exists now.' });
          }
          await stores.clubs.insert({
            id: clubId,
            collegeId: r.collegeId,
            name: r.proposedName,
            nameNormalised: normalised,
            // Phase 26: a 15B category is stored as the current one, the 15B value kept beside it.
            ...categoryInput(r.proposedCategory),
            about: r.proposedAbout ?? '',
            ...(r.clubLink.includes('instagram.com')
              ? { instagramUrl: r.clubLink }
              : { websiteUrl: r.clubLink }),
            logoUploadId: r.proposedLogoUploadId ?? null,
            at,
          });
          if (r.proposedLogoUploadId) {
            const [logo] = await stores.images.byIds([r.proposedLogoUploadId]);
            if (logo?.status === 'approved') {
              await stores.clubs.setLogoFor(clubId, {
                uploadId: r.proposedLogoUploadId,
                key400: logo.key400,
                key1080: logo.key1080,
              });
            }
          }
        }
        const club = await stores.clubs.findForUpdate(clubId);
        // Phase 26 (stage E): approving a claim makes the page active and the claimant its admin.
        if (r.kind === 'claim') {
          if (!club || club.status !== 'unclaimed') {
            throw new ServiceError('CONFLICT', { message: 'This page is no longer unclaimed.' });
          }
          await stores.clubs.activate(clubId, at);
          const others = await stores.requests.rejectOtherClaims(clubId, r.id, {
            reason: 'Another claim for this club was approved.',
            by: staffId,
            at,
            purgeAfter,
          });
          for (const other of others) {
            await emit(clubAccessDecided, {
              requestId: other.id,
              userId: other.userId,
              clubName: club.name,
              decision: 'rejected',
              reason: 'Another claim for this club was approved.',
              decidedAt: at.toISOString(),
            });
          }
        } else if (!club || club.status !== 'active') {
          throw new ServiceError('CONFLICT');
        }
        clubName = club.name;
        const startsAt = at;
        let expiresAt = addMonths(at, settings.grantMonths);
        // Phase 26: a club head is an admin titled with the role they gave; a renewal keeps
        // the role and title of the grant it replaces.
        let role = 'admin';
        let title = r.roleInClub ?? null;
        if (r.kind === 'renewal') {
          const current = await stores.grants.activeOf(r.userId, clubId);
          if (current) {
            role = current.role ?? role;
            title = current.title ?? title;
            expiresAt = addMonths(current.expiresAt, settings.grantMonths);
            await stores.grants.end(current.id, { reason: 'renewed', by: staffId, at });
            await emit(clubGrantEnded, {
              grantId: current.id,
              userId: r.userId,
              clubId,
              reason: 'renewed',
              endedAt: at.toISOString(),
            });
          }
        }
        if ((await stores.grants.activeCount(clubId)) >= settings.maxPosters) {
          throw new ServiceError('CLUB_POSTERS_FULL');
        }
        await stores.grants.insert({
          id: newId(),
          userId: r.userId,
          clubId,
          requestId: r.id,
          startsAt,
          expiresAt,
          role,
          title,
        });
      } else if (r.clubId) {
        clubName = (await stores.clubs.find(r.clubId))?.name ?? clubName;
      }
      const status = input.decision === 'approve' ? 'approved' : 'rejected';
      await stores.requests.decide(id, {
        status,
        reason: input.reason,
        by: staffId,
        at,
        clubId,
        purgeAfter,
      });
      await emit(clubAccessDecided, {
        requestId: id,
        userId: r.userId,
        clubName: clubName || 'your club',
        decision: status,
        reason: input.reason,
        decidedAt: at.toISOString(),
      });
      // The reason is on the request; audit details never hold notes.
      await recordAudit(emit, trail, {
        action: `club.request_${status}`,
        targetType: 'club_request',
        targetId: id,
      });
      return status;
    });
    logger.info({ requestId: id, outcome }, 'club access decided');
    const row = await read((/** @type {any} */ stores) => stores.requests.find(id));
    const club = row.clubId
      ? await read((/** @type {any} */ stores) => stores.clubs.find(row.clubId))
      : null;
    return adminRequestView(
      { ...row, clubName: club?.name ?? null },
      await publicIdsOf([row.userId]),
      await collegesOf([row.collegeId]),
    );
  }

  /**
   * @param {any} c @param {Map<string, any>} colleges
   * @param {{ clubsV1: boolean }} view  Phase 15B category and "hidden" while clubs.v1 is off
   */
  const adminClubView = (c, colleges, view) => ({
    clubId: c.id,
    name: c.name,
    category: shownCategory(c, view.clubsV1),
    collegeName: c.collegeId ? (colleges.get(c.collegeId)?.name ?? null) : null,
    about: c.about,
    instagram: shown(c.instagramUrl),
    website: shown(c.websiteUrl),
    status: shownStatus(c.status, view.clubsV1),
    hiddenReason: c.hiddenReason ?? null,
    disabled: Boolean(c.disabledAt),
    official: Boolean(c.official),
    activePosters: Number(c.activePosters ?? 0),
    createdAt: c.createdAt.toISOString(),
    // Phase 26
    campusName: c.campusName ?? null,
    slug: c.slug,
    // Phase 26 follow-up: the logo, or null for the placeholder.
    logo:
      c.logoKey400 && c.logoKey1080
        ? { w400: media.photoUrl(c.logoKey400), w1080: media.photoUrl(c.logoKey1080) }
        : null,
    faculty: c.facultyName
      ? {
          name: c.facultyName,
          department: c.facultyDept ?? null,
          verified: Boolean(c.facultyVerified),
        }
      : null,
  });

  /** @param {{ status: string, q?: string, cursor?: string, limit: number, noCampus?: boolean, collegeId?: string }} q */
  async function listAdminClubs({ status, q, cursor, limit, noCampus, collegeId }) {
    const after = cursor ? Buffer.from(cursor, 'base64url').toString() : null;
    const view = await staffView();
    const rows = await read((/** @type {any} */ stores) =>
      stores.clubs.list({
        // Phase 15B "hidden" covers what is now suspended or unclaimed.
        statuses: status === 'hidden' ? ['suspended', 'unclaimed'] : [status],
        q: q ? normaliseClubName(q) : null,
        after,
        limit: limit + 1,
        noCampus: Boolean(noCampus),
        collegeId: collegeId ?? null,
      }),
    );
    const page = rows.slice(0, limit);
    const colleges = await collegesOf(page.map((/** @type {any} */ c) => c.collegeId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ c) => adminClubView(c, colleges, view)),
      nextCursor:
        rows.length > limit && last ? Buffer.from(last.nameNormalised).toString('base64url') : null,
    };
  }

  /** @param {string} id */
  async function adminClub(id) {
    const [row, active] = await read(async (/** @type {any} */ stores) => [
      await stores.clubs.find(id),
      await stores.grants.activeCount(id),
    ]);
    if (!row) throw new ServiceError('NOT_FOUND');
    const campusName = row.campusId
      ? await read((/** @type {any} */ stores) => stores.clubs.campusName(row.campusId))
      : null;
    return adminClubView(
      { ...row, activePosters: active, campusName },
      await collegesOf([row.collegeId]),
      await staffView(),
    );
  }

  /**
   * @param {string} id
   * @param {{ name?: string, category?: string, about?: string, instagramUrl?: string | null, websiteUrl?: string | null, note: string }} input
   * @param {string} _staffId @param {any} trail
   */
  async function updateClub(id, input, _staffId, trail = null) {
    for (const link of [input.instagramUrl, input.websiteUrl]) if (link) httpsLink(link);
    const at = clock.now();
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const club = await stores.clubs.findForUpdate(id);
      if (!club) throw new ServiceError('NOT_FOUND');
      const nameNormalised = input.name ? normaliseClubName(input.name) : undefined;
      if (nameNormalised && nameNormalised !== club.nameNormalised) {
        if (await stores.clubs.findByName(club.collegeId, nameNormalised)) {
          throw new ServiceError('CONFLICT', { message: 'A club with this name exists.' });
        }
      }
      await stores.clubs.update(id, {
        ...input,
        ...(input.category ? categoryInput(input.category) : {}),
        nameNormalised,
        at,
      });
      await recordAudit(emit, trail, { action: 'club.updated', targetType: 'club', targetId: id });
    });
    return adminClub(id);
  }

  /** @param {string} id @param {{ hidden: boolean, note: string }} input @param {string} _staffId @param {any} trail */
  async function setClubHidden(id, input, _staffId, trail = null) {
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const club = await stores.clubs.findForUpdate(id);
      if (!club) throw new ServiceError('NOT_FOUND');
      await stores.clubs.setHidden(id, {
        hidden: input.hidden,
        reason: input.note,
        at: clock.now(),
      });
      await recordAudit(emit, trail, {
        action: input.hidden ? 'club.hidden' : 'club.shown',
        targetType: 'club',
        targetId: id,
      });
    });
    await deps.onClubChanged?.(id);
    return adminClub(id);
  }

  /** @param {{ clubId?: string, cursor?: string, limit: number }} q */
  async function listClubPosters({ clubId, cursor, limit }) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.grants.listActive({ clubId: clubId ?? null, after: decode(cursor), limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIdsOf(page.map((/** @type {any} */ g) => g.userId));
    const last = page.at(-1);
    return {
      items: page.map((/** @type {any} */ g) => ({
        grantId: g.id,
        clubId: g.clubId,
        clubName: g.clubName,
        userId: pub(g.userId),
        startsAt: g.startsAt.toISOString(),
        expiresAt: g.expiresAt.toISOString(),
      })),
      nextCursor: rows.length > limit && last ? cursorOf({ at: last.startsAt, id: last.id }) : null,
    };
  }

  /** @param {string} grantId @param {{ note: string }} _input @param {string} staffId @param {any} trail */
  async function revokeGrant(grantId, _input, staffId, trail = null) {
    const at = clock.now();
    await uow.run(async (/** @type {any} */ { stores, emit }) => {
      const ended = await stores.grants.end(grantId, { reason: 'revoked', by: staffId, at });
      if (!ended) throw new ServiceError('NOT_FOUND');
      await stores.handovers.cancelFor(ended.clubId, ended.userId, at);
      await emit(clubGrantEnded, {
        grantId,
        userId: ended.userId,
        clubId: ended.clubId,
        reason: 'revoked',
        endedAt: at.toISOString(),
      });
      await recordAudit(emit, trail, {
        action: 'club.grant_revoked',
        targetType: 'club_grant',
        targetId: grantId,
      });
    });
    return { revoked: /** @type {const} */ (true) };
  }

  // --- how access ends (events and the daily tick) -----------------------------------------

  /**
   * Ends every grant of a user and closes their open request, in the consumer's transaction.
   * @param {string} userId @param {'graduation' | 'banned' | 'deleted'} reason
   * @param {{ stores: any, emit: (e: any, p: any) => Promise<unknown> }} scope
   */
  async function endAccessOf(userId, reason, { stores, emit }) {
    const at = clock.now();
    const ended = await stores.grants.endAllFor(userId, { reason, at });
    for (const g of ended) {
      await stores.handovers.cancelFor(g.clubId, userId, at);
      await emit(clubGrantEnded, {
        grantId: g.id,
        userId,
        clubId: g.clubId,
        reason,
        endedAt: at.toISOString(),
      });
    }
    await stores.requests.withdrawOpen(userId, at);
    return ended.length;
  }

  /**
   * The daily tick: grants past 12 months end; a reminder goes out CLUB_GRANT_REMINDER_DAYS
   * before; proofs and coordinator details go CLUB_PROOF_RETENTION_DAYS after the decision.
   */
  async function accessTick() {
    const now = clock.now();
    const expired = await read((/** @type {any} */ stores) => stores.grants.expired(now, 500));
    for (const g of expired) {
      await uow.run(async (/** @type {any} */ { stores, emit }) => {
        const ended = await stores.grants.end(g.id, { reason: 'expired', by: null, at: now });
        if (ended) {
          await stores.handovers.cancelFor(g.clubId, g.userId, now);
          await emit(clubGrantEnded, {
            grantId: g.id,
            userId: g.userId,
            clubId: g.clubId,
            reason: 'expired',
            endedAt: now.toISOString(),
          });
        }
      });
    }
    const soon = new Date(now.getTime() + settings.reminderDays * DAY_MS);
    const remind = await read((/** @type {any} */ stores) => stores.grants.toRemind(soon, 500));
    for (const g of remind) {
      await uow.run(async (/** @type {any} */ { stores, emit }) => {
        await stores.grants.markReminded(g.id, now);
        await emit(clubGrantExpiring, {
          grantId: g.id,
          userId: g.userId,
          clubName: g.clubName,
          expiresAt: g.expiresAt.toISOString(),
        });
      });
    }
    const due = await read((/** @type {any} */ stores) => stores.requests.evidenceDue(now, 500));
    const keys = due.flatMap((/** @type {any} */ r) => (r.proofKey ? [r.proofKey] : []));
    if (keys.length > 0) await media.privateObjects.remove(keys);
    await uow.run((/** @type {any} */ { stores }) =>
      stores.requests.dropEvidence(due.map((/** @type {any} */ r) => r.id)),
    );
    return { expired: expired.length, reminded: remind.length, evidencePurged: due.length };
  }

  return {
    listClubs,
    getClub,
    /** Phase 26: shared with the club page use cases (not a route). */
    clubView,
    httpsLink,
    renewable,
    createClubAccessUpload,
    requestClubAccess,
    renewClubAccess,
    getMyClubAccess,
    admin: {
      listClubRequests,
      clubRequestEvidence,
      decideClubRequest,
      listAdminClubs,
      updateClub,
      setClubHidden,
      listClubPosters,
      revokeGrant,
    },
    /** Phase 26: shared with stewardship.js (not routes). */
    adminClub,
    adminClubView,
    endAccessOf,
    accessTick,
  };
}

/** The image type from its first bytes. @param {Buffer} bytes */
function sniff(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return /** @type {const} */ ('image/jpeg');
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return /** @type {const} */ ('image/png');
  return /** @type {const} */ ('image/webp');
}
