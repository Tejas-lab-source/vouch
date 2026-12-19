// @ts-check
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { makeAccess } from '../application/access.js';
import { makeCommon } from '../application/common.js';
import { makeClubConsumers } from '../application/consumers.js';
import { makeFeed } from '../application/feed.js';
import { makeFeedV2 } from '../application/feed-v2.js';
import { makePages } from '../application/pages.js';
import { makeInviteCodes } from './codes/invite-codes.js';
import { makePosts } from '../application/posts.js';
import { makeStewardship } from '../application/stewardship.js';
import { createClubsStores } from './pg/stores.js';

/** @param {string | undefined} list */
const csv = (list) =>
  (list ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Builds the clubs module's dependencies (Phase 15B, ADR 0043).
 * @param {any} ctx  Registry context.
 */
export function buildClubsDeps(ctx) {
  const { config, db, clock, logger } = ctx;
  return {
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('clubs', createClubsStores),
    read: (/** @type {(stores: any) => Promise<any>} */ fn) =>
      db.read('clubs', (/** @type {any} */ tx) => fn(createClubsStores(tx))),
    storesFor: createClubsStores,
    identity: ctx.deps.identity,
    media: ctx.deps.media,
    // Phase 19 (ADR 0077): Gossip cards in the feed (gossip's in-process API; one direction).
    gossip: ctx.deps.gossip,
    // Phase 23 (ADR 0112): event cards in the feed (events' in-process API; one direction).
    events: ctx.deps.events,
    // Phase 25 (ADR 0128): pending profiles can read but not like, follow or mark interest.
    profiles: ctx.deps.profiles,
    flags: ctx.flags,
    redis: ctx.redis?.command,
    rateLimiter: ctx.rateLimiter,
    pipelines: ctx.pipelines,
    newId: ctx.newId,
    clock,
    logger: logger.child({ module: 'clubs' }),
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    settings: {
      maxPosters: config.CLUB_MAX_POSTERS ?? 3,
      grantMonths: config.CLUB_GRANT_MONTHS ?? 12,
      reminderDays: config.CLUB_GRANT_REMINDER_DAYS ?? 30,
      proofRetentionDays: config.CLUB_PROOF_RETENTION_DAYS ?? 30,
      postsPerDay: config.CLUB_POSTS_PER_DAY ?? 5,
      premodPosts: config.CLUB_PREMOD_POSTS ?? 3,
      autopublish: config.CLUB_AUTOPUBLISH ?? true,
      requestsPerDay: config.CLUB_REQUESTS_PER_DAY ?? 3,
      guidelinesVersion: config.CLUB_GUIDELINES_VERSION ?? '2026-12-draft',
      feedCacheSeconds: config.FEED_CACHE_SECONDS ?? 30,
      maxPins: config.FEED_MAX_PINS ?? 3,
      shorteners: csv(config.FEED_SHORTENER_HOSTS),
      blockedTerms: csv(config.FEED_BLOCKED_TERMS),
      feedEnabled: config.FEED_ENABLED ?? false,
      legalRetentionDays: config.LEGAL_RETENTION_DAYS ?? 180,
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
      // Phase 25 (ADRs 0122–0125)
      feedV2Enabled: config.FEED_V2_ENABLED ?? false,
      gossipRatio: config.GOSSIP_FEED_RATIO ?? 4,
      candidates: config.FEED_V2_CANDIDATES ?? 300,
      eventsPerPage: config.EVENTS_FEED_PER_PAGE ?? 2,
      likesPerHour: config.CLUB_LIKES_PER_HOUR ?? 240,
      // Phase 26: the default of the `clubs.v1` flag (club pages, campus follows, members).
      clubsEnabled: config.CLUBS_ENABLED ?? false,
      followBoost: config.CLUB_FOLLOW_BOOST ?? 2,
      inviteDays: config.CLUB_INVITE_DAYS ?? 7,
    },
  };
}

/** @param {ReturnType<typeof buildClubsDeps>} deps */
export function buildClubsHandlers(deps) {
  const common = makeCommon(deps);
  const access = makeAccess(deps, common);
  const posts = makePosts(deps, common);
  const consumers = makeClubConsumers(deps, access, {
    onImage: posts.onImage,
    onUserGone: posts.eraseUser,
  });
  const feed = makeFeed(deps, common, posts);
  const feedV2 = makeFeedV2(deps, common, feed);
  // Phase 26: directory, team, notifications, club pins, page details, members.
  const pages = makePages({ ...deps, inviteCodes: makeInviteCodes() }, common, access);
  // Phase 26 (stage E): handovers, club events and the staff club tools.
  const stewardship = makeStewardship(deps, common, access, pages);
  /** Phase 26: recomputes the follower and post counters; a drift means a trigger missed. */
  const reconcileTick = async () => {
    const { fixed } = await deps.uow.run((/** @type {any} */ { stores }) =>
      stores.clubs.reconcileCounters(),
    );
    if (fixed > 0) deps.logger.warn({ fixed }, 'club counters drifted and were recomputed');
    return { countersFixed: fixed };
  };
  return {
    ...access,
    ...posts,
    ...feed,
    ...feedV2,
    ...pages,
    ...stewardship,
    admin: { ...access.admin, ...posts.admin, ...stewardship.admin },
    consumers,
    tick: async () => ({
      ...(await access.accessTick()),
      ...(await posts.purgeTick()),
      ...(await reconcileTick()),
      // Phase 26 follow-up: replaced, refused or unused logos and covers.
      ...(await pages.releaseUnusedPageImages()),
    }),
    /**
     * The lawful-request `clubs` scope (ADR 0036, 0044): what the account did as a poster —
     * requests (never the coordinator's details), grants, and every post with its versions.
     * @param {string} userId
     */
    lawfulExport: async (userId) => {
      const [requests, grants] = await deps.read(async (stores) => [
        await stores.requests.ofUser(userId),
        await stores.grants.ofUser(userId),
      ]);
      return {
        accessRequests: requests.map((/** @type {any} */ r) => ({
          requestId: r.id,
          kind: r.kind,
          club: r.clubName ?? r.proposedName,
          roleInClub: r.roleInClub,
          clubLink: r.clubLink,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          decidedAt: r.decidedAt?.toISOString() ?? null,
        })),
        grants: grants.map((/** @type {any} */ g) => ({
          grantId: g.id,
          clubId: g.clubId,
          startsAt: g.startsAt.toISOString(),
          expiresAt: g.expiresAt.toISOString(),
          endedAt: g.endedAt?.toISOString() ?? null,
          endReason: g.endReason ?? null,
        })),
        posts: await posts.postsBy(userId),
      };
    },
    /** The user's own club data, for the DPDP export (never the coordinator's details). @param {string} userId */
    exportFor: async (userId) => {
      const [requests, grants, guidelines] = await deps.read(async (stores) => [
        await stores.requests.ofUser(userId),
        await stores.grants.ofUser(userId),
        await stores.guidelines.ofUser(userId),
      ]);
      return {
        accessRequests: requests.map((/** @type {any} */ r) => ({
          kind: r.kind,
          club: r.clubName ?? r.proposedName,
          roleInClub: r.roleInClub,
          clubLink: r.clubLink,
          status: r.status,
          decisionReason: r.decisionReason ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
        grants: grants.map((/** @type {any} */ g) => ({
          clubId: g.clubId,
          startsAt: g.startsAt.toISOString(),
          expiresAt: g.expiresAt.toISOString(),
          endedAt: g.endedAt?.toISOString() ?? null,
          endReason: g.endReason ?? null,
        })),
        postsWritten: (await posts.postsBy(userId)).map((/** @type {any} */ p) => ({
          club: p.club,
          kind: p.kind,
          body: p.body,
          event: p.event,
          createdAt: p.createdAt,
          deletedAt: p.deletedAt,
        })),
        interestedIn: (await deps.read((stores) => stores.interests.ofUser(userId))).map(
          (/** @type {any} */ i) => ({ postId: i.postId, at: i.createdAt.toISOString() }),
        ),
        // Phase 25 (ADRs 0123, 0124, 0128)
        liked: (await deps.read((stores) => stores.likes.ofUser(userId))).map(
          (/** @type {any} */ i) => ({ postId: i.postId, at: i.createdAt.toISOString() }),
        ),
        saved: (await deps.read((stores) => stores.saves.ofUser(userId))).map(
          (/** @type {any} */ i) => ({ postId: i.postId, at: i.createdAt.toISOString() }),
        ),
        following: (await deps.read((stores) => stores.follows.ofUser(userId))).map(
          (/** @type {any} */ f) => ({ clubId: f.clubId, at: f.createdAt.toISOString() }),
        ),
        hiddenClubs: (await deps.read((stores) => stores.mutes.ofUser(userId))).map(
          (/** @type {any} */ m) => ({ clubId: m.clubId, at: m.createdAt.toISOString() }),
        ),
        guidelinesAccepted: guidelines.map((/** @type {any} */ g) => ({
          version: g.version,
          acceptedAt: g.acceptedAt.toISOString(),
        })),
      };
    },
  };
}
