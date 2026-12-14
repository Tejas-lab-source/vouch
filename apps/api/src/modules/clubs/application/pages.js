// @ts-check
import { clubGrantEnded, ServiceError } from '@vouch/contracts';
import { CLUB_COVER, fitsClubCover } from '../domain/images.js';
import { addMonths, followEligibility, memberRights, normaliseClubName } from '../domain/rules.js';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** @param {string} name */
const firstNameOf = (name) => name.trim().split(/\s+/)[0] ?? '';

/**
 * Phase 26 (stage D): the club directory and the club page around it — team, notifications,
 * the club's own pin, page details, and members added with one-time invite codes (owner
 * decision). Everything here needs `clubs.v1`. A member is shown by first name, title and a
 * verified badge only (owner decision O5); posts never name their author.
 * @param {any} deps @param {any} common @param {any} access
 */
export function makePages(deps, common, access) {
  const { uow, read, clock, settings, rateLimiter, profiles, logger, media } = deps;
  const useCase = /** @type {import('../../../platform/use-case.js').UseCaseFactory} */ (
    deps.useCase
  );
  const newId = /** @type {() => string} */ (deps.newId);
  const codes = /** @type {{ make: () => string, hash: (code: string) => string }} */ (
    deps.inviteCodes
  );
  const { v1Viewer, collegesOf, clubSummary, readable, visible, clubByRef, eligibility } = common;
  const { clubView, httpsLink } = access;

  /**
   * First names by user id (private profiles give a first name anyway). Profile cards are keyed
   * by public id. @param {readonly string[]} ids
   */
  async function firstNames(ids) {
    if (ids.length === 0) return new Map();
    try {
      const users = await deps.identity.getUsersByIds([...new Set(ids)]);
      const byPublic = new Map(users.map((/** @type {any} */ u) => [u.publicId, u.id]));
      const rows = (await profiles?.namesOf?.(ids)) ?? [];
      return new Map(
        rows.flatMap((/** @type {any} */ r) => {
          const id = byPublic.get(r.userId);
          return id ? [[id, firstNameOf(String(r.name ?? ''))]] : [];
        }),
      );
    } catch (error) {
      logger.warn({ err: error }, 'club team names unavailable');
      return new Map();
    }
  }

  /**
   * I am an admin of this (visible) club. @param {any} ctx @param {string} clubId
   * @returns {Promise<{ me: any, club: any, grant: any }>}
   */
  async function clubAdmin(ctx, clubId) {
    const me = await v1Viewer(ctx);
    const [club, grant] = await read(async (/** @type {any} */ stores) => [
      await stores.clubs.find(clubId),
      await stores.grants.activeOf(me.id, clubId),
    ]);
    if (!visible(club)) throw new ServiceError('NOT_FOUND');
    if (!grant || !memberRights(grant.role).manageMembers) {
      throw new ServiceError('FORBIDDEN', { details: { reason: 'not_club_admin' } });
    }
    return { me, club, grant };
  }

  /** @param {any} ctx @param {number} max @param {string} what */
  const limit = (ctx, max, what) =>
    rateLimiter.hit([{ key: `clubs:${what}:user:${ctx.actor?.userId}`, max, windowMs: HOUR_MS }], {
      failClosed: true,
    });

  // --- directory ------------------------------------------------------------------------------

  const listClubDirectory = useCase(
    'clubs.listClubDirectory',
    /** @param {{ cursor?: string, limit: number, q?: string, category?: string, sort: 'popular' | 'active' | 'new', recruiting?: boolean, campus: 'mine' | 'all' }} input */
    async (input, ctx) => {
      const me = await v1Viewer(ctx);
      const offset = input.cursor
        ? Math.max(0, Number(Buffer.from(input.cursor, 'base64url').toString()) || 0)
        : 0;
      const [rows, followed] = await read(async (/** @type {any} */ stores) => [
        await stores.clubs.directory({
          collegeId: me.collegeId,
          campusId: input.campus === 'mine' ? (me.campusId ?? null) : null,
          q: input.q ? normaliseClubName(input.q) : null,
          category: input.category ?? null,
          recruiting: input.recruiting ?? null,
          sort: input.sort,
          offset,
          limit: input.limit + 1,
        }),
        await stores.follows.clubIdsOf(me.id),
      ]);
      const page = rows.slice(0, input.limit);
      const colleges = await collegesOf([me.collegeId]);
      const following = new Set(followed);
      return {
        items: page.map((/** @type {any} */ c) => ({
          ...clubSummary(c, colleges, me),
          slug: c.slug,
          status: c.status === 'active' ? 'active' : 'unclaimed',
          verified: c.status === 'active',
          recruiting: Boolean(c.recruiting),
          followerCount: Number(c.followerCount ?? 0),
          postCount: Number(c.postCount ?? 0),
          following: following.has(c.id),
        })),
        nextCursor:
          rows.length > input.limit
            ? Buffer.from(String(offset + input.limit)).toString('base64url')
            : null,
      };
    },
  );

  // --- team -----------------------------------------------------------------------------------

  const getClubTeam = useCase(
    'clubs.getClubTeam',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const me = await v1Viewer(ctx);
      const club = await clubByRef(input.id, me);
      if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
      const members = await read((/** @type {any} */ stores) => stores.grants.membersOf(club.id));
      const names = await firstNames(members.map((/** @type {any} */ m) => m.userId));
      const shown = (/** @type {any} */ m) => ({
        firstName: names.get(m.userId) || 'Member',
        title: m.title ?? null,
        role: m.role ?? 'admin',
        verified: /** @type {const} */ (true),
      });
      return {
        heads: members.filter((/** @type {any} */ m) => m.role !== 'editor').map(shown),
        editors: members.filter((/** @type {any} */ m) => m.role === 'editor').map(shown),
        faculty: club.facultyName
          ? {
              name: club.facultyName,
              department: club.facultyDept ?? null,
              verified: Boolean(club.facultyVerified),
            }
          : null,
      };
    },
  );

  // --- notifications --------------------------------------------------------------------------

  const setClubNotify = useCase(
    'clubs.setClubNotify',
    /** @param {{ id: string, notify: boolean }} input */
    async (input, ctx) => {
      await limit(ctx, 120, 'toggles');
      const me = await v1Viewer(ctx);
      const club = await read((/** @type {any} */ stores) => stores.clubs.find(input.id));
      if (!readable(club, me)) throw new ServiceError('NOT_FOUND');
      // Stage E: the bell follows the follow rule, so a follow kept from before clubs.v1 (another
      // college or campus) is never told about the club's posts.
      if (input.notify) {
        const verdict = followEligibility({
          eligibility: await eligibility(me.id),
          user: me,
          club,
        });
        if (verdict !== 'ok') throw new ServiceError('FORBIDDEN', { details: { reason: verdict } });
      }
      const [changed, count] = await uow.run(async (/** @type {any} */ { stores }) => [
        await stores.follows.setNotify(me.id, club.id, input.notify),
        await stores.follows.count(club.id),
      ]);
      if (!changed) throw new ServiceError('CONFLICT', { message: 'Follow the club first.' });
      return {
        following: /** @type {const} */ (true),
        notify: input.notify,
        followerCount: Number(count),
      };
    },
  );

  // --- the club's pin -------------------------------------------------------------------------

  /** @param {boolean} on */
  const pin = (on) =>
    useCase(
      on ? 'clubs.pinClubPost' : 'clubs.unpinClubPost',
      /** @param {{ id: string, postId: string }} input */
      async (input, ctx) => {
        const { me, club } = await clubAdmin(ctx, input.id);
        const at = clock.now();
        await uow.run(async (/** @type {any} */ { stores }) => {
          await stores.clubs.findForUpdate(club.id);
          if (!on) {
            if (!(await stores.pins.removeClub(club.id, input.postId))) {
              throw new ServiceError('NOT_FOUND');
            }
            return;
          }
          const post = await stores.posts.find(input.postId);
          if (!post || post.clubId !== club.id || post.deletedAt) {
            throw new ServiceError('NOT_FOUND');
          }
          if (post.status !== 'published' || post.hiddenAt || post.disabledAt) {
            throw new ServiceError('CONFLICT', { message: 'Only a published post can be pinned.' });
          }
          // One pin per club: a new pin replaces the old one.
          await stores.pins.putClub({ postId: post.id, clubId: club.id, by: me.id, at });
        });
        return { pinned: on };
      },
    );

  // --- page details ---------------------------------------------------------------------------

  /**
   * Phase 26 follow-up: an upload for the club's logo or cover (club admins). Media checks the
   * type and size (a cover has its own, smaller cap) and caps open uploads per purpose.
   */
  const createClubPageUpload = useCase(
    'clubs.createClubPageUpload',
    /** @param {{ id: string, purpose: 'club_logo' | 'club_cover', file: { contentType: 'image/jpeg' | 'image/png' | 'image/webp', sizeBytes: number } }} input */
    async (input, ctx) => {
      await limit(ctx, 30, 'pages');
      const { me } = await clubAdmin(ctx, input.id);
      if (input.purpose === 'club_cover' && input.file.sizeBytes > CLUB_COVER.maxBytes) {
        throw new ServiceError('FILE_TOO_LARGE');
      }
      return media.createUpload({
        userId: me.id,
        purpose: input.purpose,
        contentType: input.file.contentType,
        sizeBytes: input.file.sizeBytes,
      });
    },
  );

  const IMAGE_REFUSED = 'This image was not accepted. Choose another one.';
  const COVER_SHAPE =
    'A cover must be a wide banner: between 2:1 and 4:1, at least 900 pixels wide.';

  /**
   * A page image must be my own confirmed upload of its purpose that was not refused.
   * @param {string} uploadId @param {'logo' | 'cover'} kind @param {string} userId
   */
  async function checkPageUpload(uploadId, kind, userId) {
    const upload = await media.uploadOf(uploadId);
    if (!upload || upload.userId !== userId || upload.purpose !== `club_${kind}`) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: 'Unknown image.',
        details: { field: `${kind}UploadId` },
      });
    }
    if (upload.status === 'pending' || upload.status === 'expired') {
      throw new ServiceError('UPLOAD_NOT_UPLOADED');
    }
    if (upload.status === 'rejected') {
      throw new ServiceError('VALIDATION_FAILED', {
        message: IMAGE_REFUSED,
        details: { field: `${kind}UploadId` },
      });
    }
  }

  /**
   * Applies one logo or cover change in the writing transaction (the upload's lock is already
   * held). An image that passed is shown at once; one still being checked waits in `pending_*`
   * and the page keeps the old one. Returns the upload ids no longer used.
   * @param {any} stores @param {any} club  Locked. @param {'logo' | 'cover'} kind
   * @param {string | null} uploadId
   * @returns {Promise<string[]>}
   */
  async function applyPageImage(stores, club, kind, uploadId) {
    const shown = kind === 'logo' ? club.logoUploadId : club.coverUploadId;
    const waiting = kind === 'logo' ? club.pendingLogoUploadId : club.pendingCoverUploadId;
    const unused = (/** @type {(string | null | undefined)[]} */ ids) =>
      /** @type {string[]} */ (ids.filter((u) => u && u !== uploadId));
    if (uploadId === null) {
      await stores.clubs.setImage(club.id, kind, null);
      return unused([shown, waiting]);
    }
    if (uploadId === shown) {
      await stores.clubs.setPending(club.id, kind, null);
      return unused([waiting]);
    }
    const [check] = await stores.images.byIds([uploadId]);
    if (check?.status === 'rejected') {
      throw new ServiceError('VALIDATION_FAILED', {
        message: kind === 'cover' ? `${IMAGE_REFUSED} ${COVER_SHAPE}` : IMAGE_REFUSED,
        details: { field: `${kind}UploadId` },
      });
    }
    if (check?.status === 'approved') {
      if (kind === 'cover' && !fitsClubCover(check.meta)) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: COVER_SHAPE,
          details: { field: 'coverUploadId' },
        });
      }
      await stores.clubs.setImage(club.id, kind, {
        uploadId,
        key400: check.key400,
        key1080: check.key1080,
      });
      return unused([shown, waiting]);
    }
    await stores.clubs.setPending(club.id, kind, uploadId);
    return unused([waiting]);
  }

  /** Forgets page images no club uses any more (best effort; the daily tick retries). @param {readonly string[]} uploadIds */
  async function releasePageImages(uploadIds) {
    for (const uploadId of uploadIds) {
      try {
        // The same image may be used elsewhere (an admin's own upload on two clubs).
        if (await read((/** @type {any} */ stores) => stores.images.pageImageInUse(uploadId))) {
          continue;
        }
        const upload = await media.uploadOf(uploadId);
        if (upload) await media.releaseUpload(uploadId, upload.userId);
        await uow.run((/** @type {any} */ { stores }) => stores.images.remove([uploadId]));
      } catch (err) {
        logger.warn({ err: /** @type {any} */ (err)?.name }, 'club page image release failed');
      }
    }
  }

  /**
   * Daily (clubs.tick): logos and covers no club shows or waits for, a week after they were
   * checked (replaced, refused, or uploaded and never used), are released.
   */
  async function releaseUnusedPageImages() {
    const before = new Date(clock.now().getTime() - 7 * DAY_MS);
    const rows = await read((/** @type {any} */ stores) =>
      stores.images.unusedPageImages(before, 500),
    );
    await releasePageImages(rows.map((/** @type {any} */ r) => r.uploadId));
    return { pageImagesReleased: rows.length };
  }

  const updateClubPage = useCase(
    'clubs.updateClubPage',
    /** @param {{ id: string, about?: string, recruiting?: boolean, howToJoin?: string | null, foundedYear?: number | null, instagramUrl?: string | null, websiteUrl?: string | null, facultyName?: string | null, facultyDepartment?: string | null, logoUploadId?: string | null, coverUploadId?: string | null }} input */
    async (input, ctx) => {
      await limit(ctx, 30, 'pages');
      const { me, club } = await clubAdmin(ctx, input.id);
      const { id: _id, logoUploadId, coverUploadId, ...fields } = input;
      for (const link of [fields.instagramUrl, fields.websiteUrl]) if (link) httpsLink(link);
      if (fields.howToJoin === '') fields.howToJoin = null;
      if (fields.facultyDepartment === '') fields.facultyDepartment = null;
      if (fields.facultyName === null) fields.facultyDepartment = null;
      // Phase 26 follow-up: every club admin may change the logo and the cover.
      /** @type {['logo' | 'cover', string | null][]} */
      const images = [];
      if (logoUploadId !== undefined) images.push(['logo', logoUploadId]);
      if (coverUploadId !== undefined) images.push(['cover', coverUploadId]);
      for (const [kind, uploadId] of images) {
        if (uploadId) await checkPageUpload(uploadId, kind, me.id);
      }
      const at = clock.now();
      const released = await uow.run(async (/** @type {any} */ { stores }) => {
        // Upload locks first, then the club row: the same order as the photo check's consumer.
        await stores.postImages.lock(images.flatMap(([, u]) => (u ? [u] : [])));
        const locked = await stores.clubs.findForUpdate(club.id);
        await stores.clubs.updatePage(club.id, { ...fields, at });
        /** @type {string[]} */
        const unused = [];
        for (const [kind, uploadId] of images) {
          unused.push(...(await applyPageImage(stores, locked, kind, uploadId)));
        }
        return unused;
      });
      if (released.length > 0) await releasePageImages(released);
      const fresh = await read((/** @type {any} */ stores) => stores.clubs.find(club.id));
      return clubView(fresh, me);
    },
  );

  // --- members and invites --------------------------------------------------------------------

  /** @param {any} g @param {Map<string, string>} names @param {string} myId */
  const memberView = (g, names, myId) => ({
    memberId: g.id,
    firstName: names.get(g.userId) || 'Member',
    role: g.role ?? 'admin',
    title: g.title ?? null,
    expiresAt: g.expiresAt.toISOString(),
    me: g.userId === myId,
  });

  const listClubMembers = useCase(
    'clubs.listClubMembers',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const { me, club } = await clubAdmin(ctx, input.id);
      const now = clock.now();
      const [members, invites, handover] = await read(async (/** @type {any} */ stores) => [
        await stores.grants.membersOf(club.id),
        await stores.invites.openOf(club.id, now),
        await stores.handovers.openOf(club.id),
      ]);
      const names = await firstNames(members.map((/** @type {any} */ m) => m.userId));
      const successor = handover
        ? members.find((/** @type {any} */ g) => g.userId === handover.toUserId)
        : null;
      return {
        // Phase 26 (stage E): the handover waiting for staff, if any.
        handover:
          handover && successor
            ? {
                handoverId: handover.id,
                successor: {
                  memberId: successor.id,
                  firstName: names.get(successor.userId) || 'Member',
                },
                outgoing: handover.outgoing,
                status: handover.status,
                decisionReason: handover.decisionReason ?? null,
                createdAt: handover.createdAt.toISOString(),
              }
            : null,
        members: members.map((/** @type {any} */ g) => memberView(g, names, me.id)),
        invites: invites.map((/** @type {any} */ i) => ({
          inviteId: i.id,
          title: i.title ?? null,
          expiresAt: i.expiresAt.toISOString(),
        })),
        maxMembers: settings.maxPosters,
      };
    },
  );

  const createClubInvite = useCase(
    'clubs.createClubInvite',
    /** @param {{ id: string, title?: string }} input */
    async (input, ctx) => {
      await limit(ctx, 20, 'invites');
      const { me, club } = await clubAdmin(ctx, input.id);
      const at = clock.now();
      const code = codes.make();
      const id = newId();
      const expiresAt = new Date(at.getTime() + (settings.inviteDays ?? 7) * DAY_MS);
      await uow.run(async (/** @type {any} */ { stores }) => {
        // Serialised per club, so members plus open invites stay within the cap.
        await stores.clubs.findForUpdate(club.id);
        const members = await stores.grants.activeCount(club.id);
        const open = (await stores.invites.openOf(club.id, at)).length;
        if (members + open >= settings.maxPosters) throw new ServiceError('CLUB_POSTERS_FULL');
        await stores.invites.insert({
          id,
          clubId: club.id,
          codeHash: codes.hash(code),
          title: input.title ?? null,
          createdBy: me.id,
          at,
          expiresAt,
        });
      });
      return { inviteId: id, code, expiresAt: expiresAt.toISOString() };
    },
  );

  const revokeClubInvite = useCase(
    'clubs.revokeClubInvite',
    /** @param {{ id: string, inviteId: string }} input */
    async (input, ctx) => {
      const { club } = await clubAdmin(ctx, input.id);
      const done = await uow.run((/** @type {any} */ { stores }) =>
        stores.invites.revoke(club.id, input.inviteId, clock.now()),
      );
      if (!done) throw new ServiceError('NOT_FOUND');
      return { revoked: /** @type {const} */ (true) };
    },
  );

  const redeemClubInvite = useCase(
    'clubs.redeemClubInvite',
    /** @param {{ code: string }} input */
    async (input, ctx) => {
      // Few tries per hour, so codes cannot be guessed.
      await limit(ctx, 10, 'redeem');
      const me = await v1Viewer(ctx);
      const codeHash = codes.hash(input.code);
      const at = clock.now();
      const verdictOf = async (/** @type {any} */ club) =>
        followEligibility({ eligibility: await eligibility(me.id), user: me, club });
      // Read first (outside the transaction) to check who may join.
      const peek = await read(async (/** @type {any} */ stores) => {
        const invite = await stores.invites.byHash(codeHash);
        return invite ? { invite, club: await stores.clubs.find(invite.clubId) } : null;
      });
      const open = (/** @type {any} */ i) =>
        i && !i.usedAt && !i.revokedAt && i.expiresAt.getTime() > at.getTime();
      if (!peek || !open(peek.invite) || !visible(peek.club)) throw new ServiceError('NOT_FOUND');
      const verdict = await verdictOf(peek.club);
      if (verdict !== 'ok') throw new ServiceError('FORBIDDEN', { details: { reason: verdict } });
      const grant = await uow.run(async (/** @type {any} */ { stores }) => {
        const club = await stores.clubs.findForUpdate(peek.club.id);
        const invite = await stores.invites.byHashForUpdate(codeHash);
        if (!open(invite) || !visible(club)) throw new ServiceError('NOT_FOUND');
        if (await stores.grants.activeOf(me.id, club.id)) {
          throw new ServiceError('CONFLICT', { message: 'You are already a member.' });
        }
        // The invite already holds a place under the cap.
        if ((await stores.grants.activeCount(club.id)) >= settings.maxPosters) {
          throw new ServiceError('CLUB_POSTERS_FULL');
        }
        const g = {
          id: newId(),
          userId: me.id,
          clubId: club.id,
          requestId: null,
          startsAt: at,
          expiresAt: addMonths(at, settings.grantMonths),
          role: 'editor',
          title: invite.title ?? null,
        };
        await stores.grants.insert(g);
        await stores.invites.use(invite.id, me.id, at);
        return { ...g, club };
      });
      const colleges = await collegesOf([grant.club.collegeId]);
      return {
        grantId: grant.id,
        club: clubSummary(grant.club, colleges, me),
        expiresAt: grant.expiresAt.toISOString(),
        renewable: false,
        role: /** @type {const} */ ('editor'),
      };
    },
  );

  const removeClubMember = useCase(
    'clubs.removeClubMember',
    /** @param {{ id: string, memberId: string }} input */
    async (input, ctx) => {
      const me = await v1Viewer(ctx);
      const at = clock.now();
      await uow.run(async (/** @type {any} */ { stores, emit }) => {
        const club = await stores.clubs.findForUpdate(input.id);
        if (!visible(club)) throw new ServiceError('NOT_FOUND');
        const target = await stores.grants.find(input.memberId);
        if (!target || target.clubId !== club.id || target.endedAt) {
          throw new ServiceError('NOT_FOUND');
        }
        const leaving = target.userId === me.id;
        if (!leaving) {
          const mine = await stores.grants.activeOf(me.id, club.id);
          if (!mine || !memberRights(mine.role).manageMembers) {
            throw new ServiceError('FORBIDDEN', { details: { reason: 'not_club_admin' } });
          }
        }
        if (
          (target.role ?? 'admin') === 'admin' &&
          (await stores.grants.adminCount(club.id)) <= 1
        ) {
          throw new ServiceError('CONFLICT', {
            message: 'A club needs an admin. Hand the club over first.',
          });
        }
        const ended = await stores.grants.end(target.id, { reason: 'revoked', by: me.id, at });
        await emit(clubGrantEnded, {
          grantId: ended.id,
          userId: ended.userId,
          clubId: club.id,
          reason: 'revoked',
          endedAt: at.toISOString(),
        });
        // Phase 26 (stage E): a handover the member was part of cannot go ahead.
        await stores.handovers.cancelFor(club.id, target.userId, at);
      });
      return { removed: /** @type {const} */ (true) };
    },
  );

  const renewClubMember = useCase(
    'clubs.renewClubMember',
    /** @param {{ id: string, memberId: string }} input */
    async (input, ctx) => {
      const { me, club } = await clubAdmin(ctx, input.id);
      const at = clock.now();
      const fresh = await uow.run(async (/** @type {any} */ { stores }) => {
        await stores.clubs.findForUpdate(club.id);
        const old = await stores.grants.find(input.memberId);
        if (!old || old.clubId !== club.id || old.endedAt) throw new ServiceError('NOT_FOUND');
        if (old.role !== 'editor') {
          throw new ServiceError('CONFLICT', {
            message: 'Admins renew through the club access renewal.',
          });
        }
        await stores.grants.end(old.id, { reason: 'renewed', by: me.id, at });
        const g = {
          id: newId(),
          userId: old.userId,
          clubId: club.id,
          requestId: null,
          startsAt: at,
          expiresAt: addMonths(at, settings.grantMonths),
          role: 'editor',
          title: old.title ?? null,
        };
        await stores.grants.insert(g);
        return g;
      });
      const names = await firstNames([fresh.userId]);
      return memberView(fresh, names, me.id);
    },
  );

  return {
    /** Shared with stewardship.js (not routes). */
    clubAdmin,
    firstNames,
    listClubDirectory,
    getClubTeam,
    setClubNotify,
    pinClubPost: pin(true),
    unpinClubPost: pin(false),
    updateClubPage,
    createClubPageUpload,
    releaseUnusedPageImages,
    listClubMembers,
    createClubInvite,
    revokeClubInvite,
    redeemClubInvite,
    removeClubMember,
    renewClubMember,
  };
}
