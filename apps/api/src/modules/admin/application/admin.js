// @ts-check
import { AdminPanel, FACE_SIGNUP_MIN_APP_VERSION, ServiceError } from '@vouch/contracts';
import { createAuditTrail } from '../../../platform/uow.js';
import { verifyTotp } from '../domain/totp.js';
import { makeLawful } from './lawful.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 3600 * 1000;
const AUDIT_RETENTION_MS = 2 * 365 * DAY_MS;
const DELETION_GRACE_MS = DAY_MS;
const DELETION_EVENT = 'user.deleted.v1';

/** @param {{ at: Date, id: string }} p */
const encodeCursor = ({ at, id }) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
/** @param {string | undefined} cursor */
function decodeCursor(cursor) {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/.test(id ?? '')) {
    throw new ServiceError('VALIDATION_FAILED', { message: 'Invalid cursor.' });
  }
  return { at, id: /** @type {string} */ (id) };
}

/**
 * The admin backend (Phase 10, ADR 0018). Sign-in is email + password + TOTP. Every other use
 * case needs a `vouch:admin` token with MFA (checked by the use-case chain), an account that is
 * still active (checked here on every call, so disabling takes effect at once) and, for
 * admin-only actions, the `admin` role. Every change an action makes is audited in the same
 * transaction as the change (ADR 0025): the module making it emits `audit.recorded.v1` through
 * its outbox, and `onAuditRecorded` stores it (idempotent on the audit id). Admin's own changes
 * (flags, sign-in) insert the entry in their own transaction. Details never hold notes or
 * anything personal.
 * @param {import('../ports.js').AdminDeps} deps
 */
export function makeAdmin(deps) {
  const { useCase, uow, read, crypto, tokens, rateLimiter, identity, profiles, safety } = deps;
  const { flags, sockets, panels, subscriptions, settings, clock, newId, logger } = deps;
  const moderation = safety.moderation;

  /**
   * The signed-in staff member, re-read on every call.
   * @param {any} ctx
   * @param {'moderator' | 'admin'} role  The least role allowed.
   * @returns {Promise<import('../ports.js').StaffMember>}
   */
  async function staffOf(ctx, role) {
    const adminId = ctx.actor?.userId;
    const sessionId = ctx.actor?.sessionId;
    // The session is checked on every request, so logout and revocation apply at once.
    const [staff, live] = await read(async (stores) => [
      await stores.staff.findById(adminId),
      typeof sessionId === 'string' &&
        (await stores.sessions.isLive(sessionId, adminId, clock.now())),
    ]);
    if (!staff || staff.status !== 'active' || !live) throw new ServiceError('UNAUTHENTICATED');
    if (role === 'admin' && staff.role !== 'admin') throw new ServiceError('FORBIDDEN');
    return { id: staff.id, displayName: staff.displayName, role: staff.role };
  }

  /**
   * The audit trail of one staff request, passed into the module that makes the change.
   * @param {any} ctx @param {{ id: string }} staff
   */
  const trailOf = (ctx, staff) =>
    createAuditTrail({
      actorId: staff.id,
      requestId: ctx.requestId ?? null,
      newId,
      now: clock.now,
    });

  /**
   * Inserts an audit entry inside the caller's transaction (admin's own changes).
   * @param {any} stores
   * @param {import('../../../platform/uow.js').AuditTrail} trail
   * @param {import('../../../platform/uow.js').AuditFacts} facts
   */
  const auditIn = (stores, trail, facts) => stores.audit.insert(entryRow(trail.entry(facts)));

  /** @param {import('zod').infer<typeof import('@vouch/contracts').adminActionRecorded.payload>} e */
  const entryRow = (e) => ({
    id: e.auditId,
    actorId: e.actorId,
    action: e.action,
    targetType: e.targetType,
    targetId: e.targetId,
    details: e.details,
    requestId: e.requestId,
    createdAt: new Date(/** @type {string} */ (e.occurredAt)),
  });

  /**
   * Consumer of `audit.recorded.v1`: stores the entry (at-least-once delivery, so idempotent).
   * @param {any} payload @param {{ stores: any }} scope
   */
  const onAuditRecorded = (payload, { stores }) => stores.audit.insert(entryRow(payload));

  /**
   * A read-only admin use case.
   * @template I, O
   * @param {string} name
   * @param {'moderator' | 'admin'} role
   * @param {(input: I, staff: import('../ports.js').StaffMember) => Promise<O>} run
   */
  const reader = (name, role, run) =>
    useCase(
      `admin.${name}`,
      /** @param {I} input */ async (input, ctx) => run(input, await staffOf(ctx, role)),
      { authz: 'admin' },
    );

  /**
   * An admin action. `run` gets the request's audit trail and must pass it to every change it
   * makes, so each change is audited in its own transaction (ADR 0025).
   * @template I, O
   * @param {string} name
   * @param {'moderator' | 'admin' | ((input: I) => 'moderator' | 'admin')} role
   * @param {(input: I, staff: import('../ports.js').StaffMember, trail: import('../../../platform/uow.js').AuditTrail) => Promise<O>} run
   */
  const action = (name, role, run) =>
    useCase(
      `admin.${name}`,
      /** @param {I} input */
      async (input, ctx) => {
        const staff = await staffOf(ctx, typeof role === 'function' ? role(input) : role);
        return run(input, staff, trailOf(ctx, staff));
      },
      { authz: 'admin' },
    );

  /** @param {string} publicId */
  async function userIdOf(publicId) {
    const [user] = await identity.getUsersByPublicIds([publicId]);
    if (!user) throw new ServiceError('NOT_FOUND');
    return user;
  }

  // --- Sign-in --------------------------------------------------------------------------

  const login = useCase(
    'admin.login',
    /** @param {{ email: string, password: string, totp: string }} input */
    async (input, ctx) => {
      const ip = ctx.ip ?? 'unknown';
      if (settings.ipAllowlist.length > 0 && !settings.ipAllowlist.includes(ip)) {
        throw new ServiceError('IP_NOT_ALLOWED');
      }
      const emailHmac = crypto.hmacEmail(input.email);
      await rateLimiter.hit(
        [
          { key: `admin:login:ip:${ip}`, max: 20, windowMs: 15 * MINUTE_MS },
          {
            key: `admin:login:email:${emailHmac.toString('hex')}`,
            max: 5,
            windowMs: 15 * MINUTE_MS,
          },
        ],
        { failClosed: true },
      );
      const staff = await read((stores) => stores.staff.findByEmailHmac(emailHmac));
      // The password is always checked (also for unknown accounts) so timing reveals nothing.
      const passwordOk = await crypto.verifyPassword(input.password, staff?.passwordHash ?? null);
      const refused = () => {
        logger.warn({ reason: 'admin login refused' }, 'admin login refused');
        return new ServiceError('UNAUTHENTICATED', {
          message: 'The email, password or code is wrong.',
        });
      };
      if (!staff || !passwordOk || staff.status !== 'active' || !staff.mfaEnabledAt) {
        throw refused();
      }
      const now = clock.now();
      const step = verifyTotp(crypto.decryptSecret(staff.totpSecretEnc), input.totp, now, crypto);
      const member = { id: staff.id, displayName: staff.displayName, role: staff.role };
      // A code is accepted once: its step must be newer than the last one used. The session
      // and the sign-in's audit entry are written in the same transaction that spends the code.
      const signedIn =
        step === null
          ? null
          : await uow.run(async ({ stores }) => {
              if (!(await stores.staff.useTotpStep(staff.id, step, now))) return null;
              const sessionId = newId();
              const issued = await tokens.sign(member, sessionId);
              await stores.sessions.insert({
                id: sessionId,
                adminId: staff.id,
                createdAt: now,
                expiresAt: issued.expiresAt,
              });
              await auditIn(stores, trailOf(ctx, member), {
                action: 'admin.login',
                targetType: 'admin',
                targetId: staff.id,
              });
              return issued;
            });
      if (!signedIn) throw refused();
      const { token, expiresAt } = signedIn;
      return {
        accessToken: token,
        expiresAt: expiresAt.toISOString(),
        admin: { displayName: staff.displayName, role: staff.role },
      };
    },
    { authz: 'public' },
  );

  /**
   * `POST /v1/admin/auth/logout`: revokes this session (idempotent). Needs only a valid admin
   * token, so a disabled account can still sign out.
   */
  const logout = useCase(
    'admin.logout',
    async (_input, ctx) => {
      const adminId = ctx.actor?.userId;
      const sessionId = ctx.actor?.sessionId;
      if (typeof adminId === 'string' && typeof sessionId === 'string') {
        await uow.run(async ({ stores }) => {
          if (await stores.sessions.revoke(sessionId, adminId, clock.now())) {
            await auditIn(stores, trailOf(ctx, { id: adminId }), {
              action: 'admin.logout',
              targetType: 'admin',
              targetId: adminId,
            });
          }
        });
      }
      return { loggedOut: /** @type {const} */ (true) };
    },
    { authz: 'admin' },
  );

  // --- Panels, users, deletions ---------------------------------------------------------

  const listPanels = reader('listPanels', 'moderator', async (_input, staff) => ({
    // Parsed through the contract so defaults (field kinds, action flags) are filled in.
    items: panels.filter((p) => p.roles.includes(staff.role)).map((p) => AdminPanel.parse(p)),
  }));

  const getUser = reader(
    'getUser',
    'moderator',
    /** @param {{ userId: string }} input */ async ({ userId }) => {
      const user = await userIdOf(userId);
      const [
        profileStatus,
        profileVisibility,
        searchDiscoverability,
        college,
        facts,
        discovery,
        verification,
      ] = await Promise.all([
        profiles.statusOf(user.id),
        profiles.visibilityOf?.(user.id) ?? null,
        /** @type {any} */ (deps).search?.discoverabilityOf?.(user.id) ?? null,
        read((stores) => stores.platform.collegeName(user.collegeId)),
        moderation.userFacts(user.id),
        /** @type {any} */ (profiles).discoveryOf?.(user.id) ?? null,
        /** @type {any} */ (identity).verificationFacts?.(user.id) ?? null,
      ]);
      return {
        userId: user.publicId,
        status: user.status,
        profileStatus,
        profileVisibility,
        searchDiscoverability,
        ...(discovery ? { discovery } : {}),
        collegeName: college ?? 'Unknown college',
        // Phase 31 (ADR 0144): moderators see "Phone not verified" for these accounts.
        ...(verification
          ? {
              verificationMethod: verification.verificationMethod,
              phoneVerified: verification.phoneVerified,
            }
          : {}),
        createdAt: user.createdAt.toISOString(),
        ...facts,
      };
    },
  );

  const listOverdueDeletions = reader('listOverdueDeletions', 'admin', async () => {
    const expected = subscriptions.get(DELETION_EVENT) ?? [];
    const cutoff = new Date(clock.now().getTime() - DELETION_GRACE_MS);
    const deleted = await identity.deletedBefore(cutoff, 500);
    const done = await read((stores) =>
      stores.platform.completedDeletions(deleted.map((/** @type {any} */ u) => u.id)),
    );
    const finished = new Set(done.map((/** @type {any} */ r) => `${r.userId}:${r.module}`));
    return {
      items: deleted.flatMap((/** @type {any} */ u) => {
        const pending = expected.filter((m) => !finished.has(`${u.id}:${m}`));
        return pending.length === 0
          ? []
          : [
              {
                userId: u.publicId,
                deletedAt: u.deletedAt.toISOString(),
                pendingConsumers: pending,
              },
            ];
      }),
    };
  });

  const unblock = action(
    'unblock',
    'admin',
    /** @param {{ userId: string, otherUserId: string, note: string }} input */
    async ({ userId, otherUserId }, _staff, trail) => {
      const [blocker, blocked] = [await userIdOf(userId), await userIdOf(otherUserId)];
      return safety.unblock(
        { blockerId: blocker.id, blockedId: blocked.id, auditTarget: { userId, otherUserId } },
        { actor: { audience: 'vouch:admin', mfa: true }, audit: trail },
      );
    },
  );

  // --- Reports, photos, verification, bans ----------------------------------------------

  const listReports = reader(
    'listReports',
    'moderator',
    /** @param {any} q */ (q) => moderation.listReports(q),
  );
  const getReport = reader(
    'getReport',
    'moderator',
    /** @param {{ id: string }} input */ ({ id }) => moderation.getReport(id),
  );
  const actOnReport = action(
    'actOnReport',
    /** @param {any} input */ (input) => (input.action === 'ban' ? 'admin' : 'moderator'),
    /** @param {{ id: string, action: any, note: string, banExpiresAt?: string }} input */
    async ({ id, ...body }, staff, trail) => moderation.actOnReport(id, body, staff.id, trail),
  );

  const listPhotoReviews = reader(
    'listPhotoReviews',
    'moderator',
    /** @param {any} q */ (q) => moderation.listPhotoReviews(q),
  );
  const decidePhoto = action(
    'decidePhoto',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'reject' }} input */
    async ({ id, decision }, _staff, trail) => moderation.decidePhoto(id, { decision }, trail),
  );

  const listVerificationReviews = reader(
    'listVerificationReviews',
    'moderator',
    /** @param {any} q */ (q) => moderation.listVerificationReviews(q),
  );
  // Phase 30 (A3): the colleges a moderator can confirm when approving a face account's ID.
  const listVerificationColleges = reader('listVerificationColleges', 'moderator', () =>
    /** @type {any} */ (moderation).listVerificationColleges(),
  );
  // Phase 30 (owner fix 1): face templates that failed every retry, and a staff retry.
  const listFaceTemplateFailures = reader('listFaceTemplateFailures', 'moderator', () =>
    /** @type {any} */ (moderation).listFaceTemplateFailures(),
  );
  const retryFaceTemplate = action(
    'retryFaceTemplate',
    'moderator',
    /** @param {{ id: string }} input  The face check. */
    async ({ id }, _staff, trail) => /** @type {any} */ (moderation).retryFaceTemplate(id, trail),
  );
  const decideVerification = action(
    'decideVerification',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'reject', reason?: string, overrideBanEvasion?: true, confirmedCollegeId?: string }} input */
    async ({ id, ...body }, staff, trail) =>
      moderation.decideVerification(id, body, staff.id, trail),
  );

  // Phase 15A, Stage 4 (ADRs 0034, 0035)
  const m = /** @type {any} */ (moderation);
  const listAppeals = reader(
    'listAppeals',
    'moderator',
    /** @param {any} q */ (q) => m.listAppeals(q),
  );
  const decideAppeal = action(
    'decideAppeal',
    'moderator',
    /** @param {{ id: string, decision: 'upheld' | 'overturned', note: string }} input */
    async ({ id, ...body }, staff, trail) => m.decideAppeal(id, body, staff.id, trail),
  );
  const listChatFlags = reader(
    'listChatFlags',
    'moderator',
    /** @param {any} q */ (q) => m.listChatFlags(q),
  );
  const decideChatFlag = action(
    'decideChatFlag',
    'moderator',
    /** @param {{ id: string, decision: 'confirmed' | 'dismissed' }} input */
    async ({ id, ...body }, staff, trail) => m.decideChatFlag(id, body, staff.id, trail),
  );
  const chatRulePrecision = reader('chatRulePrecision', 'moderator', () => m.chatRulePrecision());
  const listVerificationRequests = reader(
    'listVerificationRequests',
    'moderator',
    /** @param {any} q */ (q) => m.listVerificationRequests(q),
  );
  // Phase 15B (ADR 0041): reports on posts and clubs.
  const listContentReports = reader(
    'listContentReports',
    'moderator',
    /** @param {any} q */ (q) => m.listContentReports(q),
  );
  const actOnContentReport = action(
    'actOnContentReport',
    // Removing content outright is an admin decision; the rest is moderation.
    /** @param {{ action: string }} input */ (input) =>
      input.action === 'remove' ? 'admin' : 'moderator',
    /** @param {{ id: string, action: 'dismiss' | 'restore' | 'hide' | 'remove', note: string }} input */
    async ({ id, ...body }, staff, trail) => m.actOnContentReport(id, body, staff.id, trail),
  );
  // Phase 15B (ADR 0043): club access requests (moderators), clubs and posters (admins).
  const clubsAdmin = () => /** @type {any} */ (deps).clubs.admin;
  const listClubRequests = reader(
    'listClubRequests',
    'moderator',
    /** @param {any} q */ (q) => clubsAdmin().listClubRequests(q),
  );
  const getClubRequestEvidence = action(
    'getClubRequestEvidence',
    'moderator',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => clubsAdmin().clubRequestEvidence(id, staff.id, trail),
  );
  const decideClubRequest = action(
    'decideClubRequest',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'reject', reason: string }} input */
    async ({ id, ...body }, staff, trail) =>
      clubsAdmin().decideClubRequest(id, body, staff.id, trail),
  );
  const listAdminClubs = reader(
    'listAdminClubs',
    'admin',
    /** @param {any} q */ (q) => clubsAdmin().listAdminClubs(q),
  );
  const updateAdminClub = action(
    'updateAdminClub',
    'admin',
    /** @param {any} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().updateClub(id, body, staff.id, trail),
  );
  const hideAdminClub = action(
    'hideAdminClub',
    'admin',
    /** @param {{ id: string, hidden: boolean, note: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().setClubHidden(id, body, staff.id, trail),
  );
  const listClubPosters = reader(
    'listClubPosters',
    'admin',
    /** @param {any} q */ (q) => clubsAdmin().listClubPosters(q),
  );
  const revokeClubGrant = action(
    'revokeClubGrant',
    'admin',
    /** @param {{ id: string, note: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().revokeGrant(id, body, staff.id, trail),
  );

  // Phase 26 (stage E): unclaimed clubs, campuses, the faculty check (admins) and handovers
  // (moderators, like claims and access requests).
  const createAdminClub = action(
    'createAdminClub',
    'admin',
    /** @param {any} input */
    async (input, staff, trail) => clubsAdmin().createClub(input, staff.id, trail),
  );
  const assignAdminClubCampus = action(
    'assignAdminClubCampus',
    'admin',
    /** @param {{ id: string, campusId: string, note: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().assignCampus(id, body, staff.id, trail),
  );
  const verifyAdminClubFaculty = action(
    'verifyAdminClubFaculty',
    'admin',
    /** @param {{ id: string, verified: boolean, note: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().verifyFaculty(id, body, staff.id, trail),
  );
  const listAdminClubCampuses = reader('listAdminClubCampuses', 'admin', () =>
    clubsAdmin().listCampuses(),
  );
  const listAdminClubHandovers = reader(
    'listAdminClubHandovers',
    'moderator',
    /** @param {any} q */ (q) => clubsAdmin().listHandovers(q),
  );
  const decideAdminClubHandover = action(
    'decideAdminClubHandover',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'reject', reason: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().decideHandover(id, body, staff.id, trail),
  );

  // Phase 15B, Stage 2 (ADR 0044): club posts. Review and hiding are moderation; removing a
  // post and seeing who wrote it are admin decisions.
  const listPostReviews = reader(
    'listPostReviews',
    'moderator',
    /** @param {any} q */ (q) => clubsAdmin().listPostReviews(q),
  );
  const decidePost = action(
    'decidePost',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'hold' | 'reject', reason: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().decidePost(id, body, staff.id, trail),
  );
  const listAdminPosts = reader(
    'listAdminPosts',
    'moderator',
    /** @param {any} q */ (q) => clubsAdmin().listAdminPosts(q),
  );
  const hideAdminPost = action(
    'hideAdminPost',
    'moderator',
    /** @param {{ id: string, hidden: boolean, note: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().setPostHidden(id, body, staff.id, trail),
  );
  const removeAdminPost = action(
    'removeAdminPost',
    'admin',
    /** @param {{ id: string, reason: string }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().removePost(id, body, staff.id, trail),
  );
  const getPostHistory = action(
    'getPostHistory',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => clubsAdmin().postHistory(id, staff.id, trail),
  );

  // Phase 15B, Stage 4 (ADR 0045): pins and Post as Vouch (admins).
  const pinAdminPost = action(
    'pinAdminPost',
    'admin',
    /** @param {{ id: string, scope: 'all' | 'college' }} input */
    async ({ id, ...body }, staff, trail) => clubsAdmin().pinPost(id, body, staff.id, trail),
  );
  const unpinAdminPost = action(
    'unpinAdminPost',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => clubsAdmin().unpinPost(id, {}, staff.id, trail),
  );
  const createAdminPost = action(
    'createAdminPost',
    'admin',
    /** @param {any} input */
    async (input, staff, trail) => clubsAdmin().createStaffPost(input, staff.id, trail),
  );

  // Phase 19 (ADRs 0072 to 0076): Gossip review queues, takedown, the audited author reveal,
  // nicknames and the blocklist. Moderators never see authors; revealing is admin-only.
  const gossipAdmin = () => /** @type {any} */ (deps).gossip.admin;
  const listGossipPosts = reader(
    'listGossipPosts',
    'moderator',
    /** @param {any} q */ (q) => gossipAdmin().listPosts(q),
  );
  const decideGossipPost = action(
    'decideGossipPost',
    'moderator',
    /** @param {{ id: string, decision: 'approve' | 'reject', reason: string }} input */
    async ({ id, ...body }, staff, trail) =>
      gossipAdmin().decide({ id, ...body, staffId: staff.id, trail }),
  );
  const removeGossipPost = action(
    'removeGossipPost',
    'moderator',
    /** @param {{ id: string, reason: string }} input */
    async ({ id, reason }, staff, trail) =>
      gossipAdmin().remove({ id, reason, staffId: staff.id, trail }),
  );
  const holdGossipPost = action(
    'holdGossipPost',
    'admin',
    /** @param {{ id: string, hold: boolean, reason: string }} input */
    async (input, _staff, trail) => gossipAdmin().legalHold({ ...input, trail }),
  );
  const revealGossipAuthor = action(
    'revealGossipAuthor',
    'admin',
    /** @param {{ id: string, reason: string }} input */
    async ({ id, reason }, staff, trail) =>
      gossipAdmin().revealAuthor({ id, reason, staffId: staff.id, trail }),
  );
  const restrictGossipAuthor = action(
    'restrictGossipAuthor',
    'moderator',
    /** @param {{ id: string, reason: string, expiresAt?: string }} input */
    async ({ id, ...body }, staff, trail) =>
      gossipAdmin().restrictAuthor({ id, ...body, staffId: staff.id, trail }),
  );
  // Phase 21 (ADR 0092): the Search anomaly queue. The detail view is an action: it is audited
  // and written to the personal-data access log.
  const searchAdmin = () => /** @type {any} */ (deps).search.admin;
  const listSearchAnomalies = reader(
    'listSearchAnomalies',
    'moderator',
    /** @param {any} q */ (q) => searchAdmin().listAnomalies(q),
  );
  const getSearchAnomaly = action(
    'getSearchAnomaly',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => searchAdmin().getAnomaly({ id, staffId: staff.id, trail }),
  );
  const reviewSearchAnomaly = action(
    'reviewSearchAnomaly',
    'moderator',
    /** @param {{ id: string, note: string }} input */
    async ({ id, note }, staff, trail) =>
      searchAdmin().reviewAnomaly({ id, note, staffId: staff.id, trail }),
  );
  // Phase 26: campus change requests (identity owns the data and audits each decision).
  const listCampusRequests = reader(
    'listCampusRequests',
    'moderator',
    /** @param {any} q */ (q) => /** @type {any} */ (identity).campusAdmin.listRequests(q),
  );
  const decideCampusRequest = action(
    'decideCampusRequest',
    'moderator',
    /** @param {{ id: string, decision: 'approved' | 'rejected', note?: string }} input */
    async (input, staff, trail) =>
      /** @type {any} */ (identity).campusAdmin.decideRequest({
        ...input,
        staffId: staff.id,
        trail,
      }),
  );
  // Phase 29 (ADR 0135): Radar campus areas (radar owns the data and audits each change).
  const radarAreas = () => /** @type {any} */ (deps).radar.areasAdmin;
  const listRadarAreas = reader(
    'listRadarAreas',
    'admin',
    /** @param {any} q */ (q) => radarAreas().list(q),
  );
  const putRadarArea = action(
    'putRadarArea',
    'admin',
    /** @param {{ id: string, clusterId: string, name: string, cells: string[] }} input */
    async (input, _staff, trail) => radarAreas().save({ ...input, trail }),
  );
  const deleteRadarArea = action(
    'deleteRadarArea',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, _staff, trail) => radarAreas().remove({ id, trail }),
  );
  // Phase 34 (Meet here): meeting places per campus (chat's staff API; audited there).
  const meetAdmin = () => /** @type {any} */ (deps).chat.meetAdmin;
  const listMeetPlaces = reader(
    'listMeetPlaces',
    'admin',
    /** @param {any} q */ (q) => meetAdmin().list(q),
  );
  const createMeetPlace = action(
    'createMeetPlace',
    'admin',
    /** @param {any} input */
    async (input, _staff, trail) => meetAdmin().save({ ...input, id: undefined, trail }),
  );
  const updateMeetPlace = action(
    'updateMeetPlace',
    'admin',
    /** @param {any} input */
    async (input, _staff, trail) => meetAdmin().save({ ...input, trail }),
  );
  // Phase 23 (ADR 0108): Events staff. Every write is audited by events in the same transaction;
  // the address-access list is an action (audited, never shows an address).
  const eventsAdmin = () => /** @type {any} */ (deps).events.admin;
  const listAdminHostApplications = reader(
    'listAdminHostApplications',
    'moderator',
    /** @param {any} q */ (q) => eventsAdmin().listHostApplications(q),
  );
  const decideAdminHostApplication = action(
    'decideAdminHostApplication',
    'moderator',
    /** @param {any} input */
    async (input, staff, trail) =>
      eventsAdmin().decideHostApplication({ ...input, staffId: staff.id, trail }),
  );
  const getAdminHostApplicationDocument = action(
    'getAdminHostApplicationDocument',
    'moderator',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) =>
      eventsAdmin().hostApplicationDocument({ id, staffId: staff.id, trail }),
  );
  const listAdminEventApprovals = reader(
    'listAdminEventApprovals',
    'moderator',
    /** @param {any} q */ (q) => eventsAdmin().listApprovals(q),
  );
  const decideAdminEvent = action(
    'decideAdminEvent',
    'moderator',
    /** @param {any} input */
    async (input, staff, trail) =>
      eventsAdmin().decideEvent({ ...input, staffId: staff.id, trail }),
  );
  const cancelAdminEvent = action(
    'cancelAdminEvent',
    'moderator',
    /** @param {any} input */
    async (input, _staff, trail) => eventsAdmin().cancelEvent({ ...input, trail }),
  );
  const listAdminEventRatingFlags = reader(
    'listAdminEventRatingFlags',
    'moderator',
    /** @param {any} q */ (q) => eventsAdmin().listRatingFlags(q),
  );
  const resolveAdminEventRatingFlag = action(
    'resolveAdminEventRatingFlag',
    'moderator',
    /** @param {any} input */
    async (input, staff, trail) =>
      eventsAdmin().resolveRatingFlag({ ...input, staffId: staff.id, trail }),
  );
  const listAdminEventCategories = reader('listAdminEventCategories', 'admin', () =>
    eventsAdmin().listCategories(),
  );
  const putAdminEventCategory = action(
    'putAdminEventCategory',
    'admin',
    /** @param {{ key: string } & Record<string, unknown>} input */
    async ({ key, ...value }, _staff, trail) => eventsAdmin().putCategory({ key, value, trail }),
  );
  const listAdminEventLocalities = reader(
    'listAdminEventLocalities',
    'admin',
    /** @param {any} q */ (q) => eventsAdmin().listLocalities(q),
  );
  const putAdminEventLocality = action(
    'putAdminEventLocality',
    'admin',
    /** @param {{ id: string } & Record<string, unknown>} input */
    async ({ id, ...value }, _staff, trail) => eventsAdmin().putLocality({ id, value, trail }),
  );
  const listAdminEventAddressAccess = action(
    'listAdminEventAddressAccess',
    'admin',
    /** @param {any} q */
    async (q, staff, trail) => eventsAdmin().listAddressAccess({ ...q, staffId: staff.id, trail }),
  );
  // Phase 22 (ADR 0099): the chat game deck manager. Admin only; every write is audited.
  const deckAdmin = () => /** @type {any} */ (deps).chat.admin;
  const listGamePrompts = reader(
    'listGamePrompts',
    'admin',
    /** @param {any} q */ (q) => deckAdmin().list(q),
  );
  const lintGamePrompt = reader(
    'lintGamePrompt',
    'admin',
    /** @param {any} input */ (input) => deckAdmin().lint(input),
  );
  const createGamePrompt = action(
    'createGamePrompt',
    'admin',
    /** @param {any} input */
    async (input, staff, trail) => deckAdmin().create({ input, staffId: staff.id, trail }),
  );
  const updateGamePrompt = action(
    'updateGamePrompt',
    'admin',
    /** @param {any} input */
    async ({ id, ...body }, _staff, trail) => deckAdmin().update({ id, input: body, trail }),
  );
  const retireGamePrompt = action(
    'retireGamePrompt',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, _staff, trail) => deckAdmin().retire({ id, trail }),
  );
  const listGossipNicknames = reader('listGossipNicknames', 'admin', () =>
    gossipAdmin().listNicknames(),
  );
  const createGossipNickname = action(
    'createGossipNickname',
    'admin',
    /** @param {{ id: string, text: string }} input */
    async (input, _staff, trail) => gossipAdmin().createNickname({ ...input, trail }),
  );
  const updateGossipNickname = action(
    'updateGossipNickname',
    'admin',
    /** @param {any} input */
    async (input, _staff, trail) => gossipAdmin().updateNickname({ ...input, trail }),
  );
  const deleteGossipNickname = action(
    'deleteGossipNickname',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, _staff, trail) => gossipAdmin().deleteNickname({ id, trail }),
  );
  const listGossipBlocklist = reader(
    'listGossipBlocklist',
    'admin',
    /** @param {any} q */ (q) => gossipAdmin().listBlocklist(q),
  );
  const addGossipBlocklistTerm = action(
    'addGossipBlocklistTerm',
    'admin',
    /** @param {any} input */
    async (input, staff, trail) => gossipAdmin().addTerm({ ...input, staffId: staff.id, trail }),
  );
  const updateGossipBlocklistTerm = action(
    'updateGossipBlocklistTerm',
    'admin',
    /** @param {any} input */
    async (input, staff, trail) => gossipAdmin().updateTerm({ ...input, staffId: staff.id, trail }),
  );
  const listGossipColleges = reader('listGossipColleges', 'admin', () =>
    gossipAdmin().listColleges(),
  );
  const exportGossipCorpus = action(
    'exportGossipCorpus',
    'admin',
    /** @param {{ limit: number }} q */
    async ({ limit }, staff, trail) =>
      gossipAdmin().exportCorpus({ limit, staffId: staff.id, trail }),
  );
  const removeGossipBlocklistTerm = action(
    'removeGossipBlocklistTerm',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => gossipAdmin().removeTerm({ id, staffId: staff.id, trail }),
  );

  // Owner fix (ADR 0035): a Path 1 face check is passed or failed by a moderator, by eye.
  const getVerificationRequestImage = action(
    'getVerificationRequestImage',
    'moderator',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => m.requestImage(id, staff.id, trail),
  );
  const decideVerificationRequest = action(
    'decideVerificationRequest',
    'moderator',
    /** @param {{ id: string, decision: 'pass' | 'fail', note: string, overrideBanEvasion?: true }} input */
    async ({ id, ...body }, staff, trail) => m.decideRequest(id, body, staff.id, trail),
  );

  // Phase 15A, Stage 5 (ADR 0037): the grievance queue (admins, as grievance officer).
  const listGrievances = reader(
    'listGrievances',
    'admin',
    /** @param {any} q */ (q) => m.listGrievances(q),
  );
  const resolveGrievance = action(
    'resolveGrievance',
    'admin',
    /** @param {{ id: string, outcome: 'resolved' | 'rejected', note: string }} input */
    async ({ id, ...body }, staff, trail) => m.resolveGrievance(id, body, staff.id, trail),
  );

  const getVerificationImage = action(
    'getVerificationImage',
    'moderator',
    /** @param {{ id: string, kind: 'id_front' | 'id_back' | 'selfie' | 'reference' | 'liveness' }} input */
    async ({ id, kind }, staff, trail) =>
      /** @type {any} */ (moderation).verificationImage(id, kind, staff.id, trail),
  );

  const listBans = reader(
    'listBans',
    'moderator',
    /** @param {any} q */ (q) => moderation.listBans(q),
  );
  const createBan = action(
    'createBan',
    'admin',
    /** @param {{ userId: string, reason: string, expiresAt?: string }} input */
    async ({ userId, reason, expiresAt }, staff, trail) => {
      const user = await userIdOf(userId);
      if (user.status === 'deleted') throw new ServiceError('NOT_FOUND');
      return moderation.createBan({
        userId: user.id,
        reason,
        expiresAt: expiresAt ?? null,
        actorId: staff.id,
        trail,
        targetId: userId,
      });
    },
  );
  const liftBan = action(
    'liftBan',
    'admin',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => moderation.liftBan(id, staff.id, trail),
  );

  // Phase 18 (ADR 0069): feature restrictions and their review queue.
  // A Gossip restriction names a person who wrote anonymous posts, so only admins see those
  // rows (ADR 0072): a moderator's list is always Radar's.
  const listRestrictions = reader(
    'listRestrictions',
    'moderator',
    /** @param {any} q */ (q, staff) => {
      if (staff.role === 'admin') return moderation.listRestrictions(q);
      if (q.feature === 'gossip') throw new ServiceError('FORBIDDEN');
      return moderation.listRestrictions({ ...q, feature: 'radar' });
    },
  );
  const getRestriction = reader(
    'getRestriction',
    'moderator',
    /** @param {{ id: string }} input */ async ({ id }, staff) => {
      const found = await moderation.getRestriction(id);
      if (found.feature === 'gossip' && staff.role !== 'admin') throw new ServiceError('NOT_FOUND');
      return found;
    },
  );
  const createRestriction = action(
    'createRestriction',
    'admin',
    /** @param {{ userId: string, feature: 'radar' | 'gossip', reason: string, expiresAt?: string }} input */
    async ({ userId, feature, reason, expiresAt }, staff, trail) => {
      const user = await userIdOf(userId);
      if (user.status === 'deleted') throw new ServiceError('NOT_FOUND');
      return moderation.createRestriction({
        userId: user.id,
        feature,
        reason,
        source: 'admin',
        trigger: 'admin',
        expiresAt: expiresAt ?? null,
        actorId: staff.id,
        trail,
        targetId: userId,
      });
    },
  );
  const liftRestriction = action(
    'liftRestriction',
    'moderator',
    /** @param {{ id: string }} input */
    async ({ id }, staff, trail) => moderation.liftRestriction(id, staff.id, trail),
  );
  const reviewRestriction = action(
    'reviewRestriction',
    'moderator',
    /** @param {{ id: string, decision: 'keep' }} input */
    async ({ id }, staff, trail) => moderation.keepRestriction(id, staff.id, trail),
  );

  // --- Audit log and flags --------------------------------------------------------------

  const listAuditLog = reader(
    'listAuditLog',
    'admin',
    /** @param {{ cursor?: string, limit: number, targetType?: string, targetId?: string }} q */
    async ({ cursor, limit, targetType, targetId }) => {
      const rows = await read((stores) =>
        stores.audit.list({ before: decodeCursor(cursor), limit: limit + 1, targetType, targetId }),
      );
      const page = rows.slice(0, limit);
      const names = await read((stores) =>
        stores.staff.namesOf([...new Set(page.map((/** @type {any} */ r) => r.actorId))]),
      );
      const last = page.at(-1);
      return {
        items: page.map((/** @type {any} */ r) => ({
          id: r.id,
          actorName: names.get(r.actorId) ?? 'Removed account',
          action: r.action,
          targetType: r.targetType,
          targetId: r.targetId,
          details: r.details,
          createdAt: r.createdAt.toISOString(),
        })),
        nextCursor:
          rows.length > limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
      };
    },
  );

  /** @param {any} row */
  const flagView = (row) => ({
    key: row.key,
    enabled: row.enabled,
    rules: row.rules,
    updatedAt: row.updatedAt.toISOString(),
  });

  // Phase 17, Stage 4 (ADR 0062): ranking experiments, recommendation metrics and fairness
  // reports (discovery's staff API). Starting and stopping an experiment is an admin decision.
  const discoveryAdmin = () => /** @type {any} */ (deps).discovery.admin;
  const listExperiments = reader('listExperiments', 'admin', () =>
    discoveryAdmin().listExperiments(),
  );
  const startExperiment = action(
    'startExperiment',
    'admin',
    /** @param {any} input */
    (input, staff, trail) => discoveryAdmin().startExperiment(input, staff.id, trail),
  );
  const stopExperiment = action(
    'stopExperiment',
    'admin',
    /** @param {{ id: string, note: string }} input */
    ({ id, ...body }, staff, trail) => discoveryAdmin().stopExperiment(id, body, staff.id, trail),
  );
  const getRecsMetrics = reader(
    'getRecsMetrics',
    'admin',
    /** @param {{ days: number }} q */ (q) => discoveryAdmin().metrics(q),
  );
  const getFairnessReports = reader('getFairnessReports', 'admin', () =>
    discoveryAdmin().fairness(),
  );

  /**
   * Flags the apps know about that may have no stored row yet. They are listed with the server
   * default that applies until an admin saves one (no rules), so staff can find and turn them
   * on, for example `club.feed`. Phase 27: the list and its defaults come from the one flag
   * registry (platform/flag-registry.js), so each default follows its env var.
   */
  /** @type {Record<string, boolean>} */
  const KNOWN_FLAGS = { ...settings.flagDefaults };
  const listFlags = reader('listFlags', 'admin', async () => {
    const stored = (await read((stores) => stores.flags.list())).map(flagView);
    const have = new Set(stored.map((/** @type {{ key: string }} */ f) => f.key));
    const missing = Object.entries(KNOWN_FLAGS)
      .filter(([key]) => !have.has(key))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, enabled]) => ({
        key,
        enabled,
        rules: [],
        updatedAt: new Date(0).toISOString(),
      }));
    return { items: [...stored, ...missing] };
  });

  // Phase 30 (ADR 0138): why new face sign-ups are (un)available; never the raw flag alone.
  const getFaceSignupStatus = reader('getFaceSignupStatus', 'admin', async () => {
    const result = deps.faceSignup
      ? await deps.faceSignup({})
      : { available: false, blocks: ['flag_off'] };
    return { ...result, minAppVersion: FACE_SIGNUP_MIN_APP_VERSION };
  });

  const putFlag = action(
    'putFlag',
    'admin',
    /** @param {{ key: string, enabled: boolean, rules: unknown[] }} input */
    async ({ key, enabled, rules }, _staff, trail) => {
      const row = await uow.run(async ({ stores }) => {
        const put = await stores.flags.put(key, enabled, rules, clock.now());
        await auditIn(stores, trail, {
          action: 'flag.put',
          targetType: 'flag',
          targetId: key,
          details: { enabled, rules: rules.length },
        });
        return put;
      });
      await flags.invalidate();
      sockets.broadcast('config.changed', {});
      return flagView(row);
    },
  );

  // Phase 33, Stage 6: college opening dates.
  /** @param {any} row */
  const openingView = (row) => ({
    id: row.collegeId,
    name: row.name,
    opensAt: row.opensAt ? new Date(row.opensAt).toISOString() : null,
    members: Number(row.members ?? 0),
  });
  const listCollegeOpenings = reader('listCollegeOpenings', 'admin', async () => ({
    items: (await read((stores) => stores.openings.list())).map(openingView),
  }));
  const putCollegeOpening = action(
    'putCollegeOpening',
    'admin',
    /** @param {{ id: string, opensAt: string | null }} input */
    async ({ id: collegeId, opensAt }, _staff, trail) => {
      const row = await uow.run(async ({ stores }) => {
        const put = await stores.openings.put(
          collegeId,
          opensAt === null ? null : new Date(opensAt),
          clock.now(),
        );
        if (!put) throw new ServiceError('NOT_FOUND');
        await auditIn(stores, trail, {
          action: 'college.opening',
          targetType: 'college',
          targetId: collegeId,
          details: { opensAt },
        });
        return put;
      });
      deps.opening?.invalidate();
      sockets.broadcast('config.changed', {});
      return openingView(row);
    },
  );

  /** `admin.retentionTick` (nightly): audit entries older than 2 years; expired sessions. */
  // Phase 15A, Stage 5 (ADR 0036): lawful requests.
  const lawful = makeLawful(/** @type {any} */ (deps), {
    action,
    reader,
    auditIn,
    userIdOf,
    encodeCursor,
    decodeCursor,
  });

  const retention = async () => ({
    ...(await uow.run(async ({ stores }) => ({
      audit: await stores.audit.purge(new Date(clock.now().getTime() - AUDIT_RETENTION_MS)),
      sessions: await stores.sessions.purge(new Date(clock.now().getTime() - DAY_MS)),
    }))),
    // Lawful packages expire after LAWFUL_EXPORT_TTL_HOURS; their disclosure records stay.
    lawfulPackages: await lawful.purgeExpiredPackages(),
  });

  return {
    login,
    logout,
    listPanels,
    getUser,
    listOverdueDeletions,
    unblock,
    listReports,
    getReport,
    actOnReport,
    listPhotoReviews,
    decidePhoto,
    listVerificationReviews,
    decideVerification,
    getVerificationImage,
    listAppeals,
    decideAppeal,
    listChatFlags,
    decideChatFlag,
    chatRulePrecision,
    listVerificationRequests,
    getVerificationRequestImage,
    decideVerificationRequest,
    listContentReports,
    actOnContentReport,
    listClubRequests,
    getClubRequestEvidence,
    decideClubRequest,
    listAdminClubs,
    updateAdminClub,
    hideAdminClub,
    listClubPosters,
    revokeClubGrant,
    createAdminClub,
    assignAdminClubCampus,
    verifyAdminClubFaculty,
    listAdminClubCampuses,
    listAdminClubHandovers,
    decideAdminClubHandover,
    listPostReviews,
    decidePost,
    listAdminPosts,
    hideAdminPost,
    removeAdminPost,
    getPostHistory,
    pinAdminPost,
    unpinAdminPost,
    createAdminPost,
    listGossipPosts,
    listSearchAnomalies,
    listCampusRequests,
    listRadarAreas,
    putRadarArea,
    deleteRadarArea,
    listMeetPlaces,
    createMeetPlace,
    updateMeetPlace,
    decideCampusRequest,
    listAdminHostApplications,
    decideAdminHostApplication,
    getAdminHostApplicationDocument,
    listAdminEventApprovals,
    decideAdminEvent,
    cancelAdminEvent,
    listAdminEventRatingFlags,
    resolveAdminEventRatingFlag,
    listAdminEventCategories,
    putAdminEventCategory,
    listAdminEventLocalities,
    putAdminEventLocality,
    listAdminEventAddressAccess,
    getSearchAnomaly,
    reviewSearchAnomaly,
    listGamePrompts,
    lintGamePrompt,
    createGamePrompt,
    updateGamePrompt,
    retireGamePrompt,
    decideGossipPost,
    removeGossipPost,
    holdGossipPost,
    revealGossipAuthor,
    restrictGossipAuthor,
    listGossipNicknames,
    createGossipNickname,
    updateGossipNickname,
    deleteGossipNickname,
    listGossipBlocklist,
    addGossipBlocklistTerm,
    updateGossipBlocklistTerm,
    listGossipColleges,
    listVerificationColleges,
    listFaceTemplateFailures,
    retryFaceTemplate,
    exportGossipCorpus,
    removeGossipBlocklistTerm,
    listBans,
    createBan,
    liftBan,
    listRestrictions,
    getRestriction,
    createRestriction,
    liftRestriction,
    reviewRestriction,
    listAuditLog,
    listFlags,
    getFaceSignupStatus,
    putFlag,
    listCollegeOpenings,
    putCollegeOpening,
    listExperiments,
    startExperiment,
    stopExperiment,
    getRecsMetrics,
    getFairnessReports,
    listGrievances,
    resolveGrievance,
    createLawfulRequest: lawful.createLawfulRequest,
    listLawfulRequests: lawful.listLawfulRequests,
    decideLawfulRequest: lawful.decideLawfulRequest,
    getLawfulPackage: lawful.getLawfulPackage,
    closeLawfulRequest: lawful.closeLawfulRequest,
    retention,
    onAuditRecorded,
  };
}
