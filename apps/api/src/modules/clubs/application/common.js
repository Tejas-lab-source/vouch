// @ts-check
import { ServiceError } from '@vouch/contracts';
import { checkFeedLink } from '../domain/text.js';
import { accessEligibility, shownCategory } from '../domain/rules.js';

/**
 * @typedef {object} ClubsSettings
 * @property {number} maxPosters  CLUB_MAX_POSTERS
 * @property {number} grantMonths  CLUB_GRANT_MONTHS
 * @property {number} reminderDays  CLUB_GRANT_REMINDER_DAYS
 * @property {number} proofRetentionDays  CLUB_PROOF_RETENTION_DAYS
 * @property {number} postsPerDay  CLUB_POSTS_PER_DAY
 * @property {number} premodPosts  CLUB_PREMOD_POSTS
 * @property {boolean} autopublish  CLUB_AUTOPUBLISH
 * @property {number} requestsPerDay  CLUB_REQUESTS_PER_DAY
 * @property {string} guidelinesVersion  CLUB_GUIDELINES_VERSION
 * @property {number} feedCacheSeconds  FEED_CACHE_SECONDS
 * @property {number} maxPins  FEED_MAX_PINS
 * @property {string[]} shorteners  FEED_SHORTENER_HOSTS
 * @property {string[]} blockedTerms  FEED_BLOCKED_TERMS
 * @property {boolean} feedEnabled  FEED_ENABLED (the default of the `club.feed` flag)
 * @property {number} legalRetentionDays  LEGAL_RETENTION_DAYS
 * @property {number} uploadMaxBytes
 * @property {boolean} [feedV2Enabled]  FEED_V2_ENABLED (the default of the `feed.v2` flag)
 * @property {number} [gossipRatio]  GOSSIP_FEED_RATIO
 * @property {number} [candidates]  FEED_V2_CANDIDATES
 * @property {number} [eventsPerPage]  EVENTS_FEED_PER_PAGE
 * @property {number} [likesPerHour]  CLUB_LIKES_PER_HOUR
 * @property {boolean} [clubsEnabled]  CLUBS_ENABLED (the default of the `clubs.v1` flag)
 * @property {number} [followBoost]  CLUB_FOLLOW_BOOST
 * @property {number} [inviteDays]  CLUB_INVITE_DAYS
 */

/**
 * Shared helpers of the clubs module: the feature gate, who may ask for access, and the
 * views of clubs. A club view describes the club only, never a person (ADR 0044).
 * @param {any} deps
 */
export function makeCommon(deps) {
  const { identity, media, read, flags, settings, profiles } = deps;

  /**
   * The signed-in user, active, with the club feed on for them (owner decision D1: the
   * `club.feed` flag, or FEED_ENABLED when none is stored). FEATURE_DISABLED otherwise.
   * @param {any} ctx
   */
  async function viewer(ctx) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const on = await flags.isEnabledOr(
      'club.feed',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.feedEnabled,
    );
    if (!on) throw new ServiceError('FEATURE_DISABLED');
    // Phase 26: with clubs.v1 off, responses keep the Phase 15B categories.
    const clubsV1 = await clubsOn(user);
    return /** @type {{ id: string, publicId: string, collegeId: string, status: string, campusId?: string | null, clubsV1: boolean }} */ ({
      ...user,
      clubsV1,
    });
  }

  /**
   * Phase 25 (ADR 0128): likes, follows and "Interested" need an active profile; a pending
   * profile can still read, save, hide and report. Fails closed.
   * @param {string} userId
   */
  async function requireActiveProfile(userId) {
    const active = await Promise.resolve(profiles?.isActive?.(userId)).catch(() => false);
    if (active !== true) throw new ServiceError('PROFILE_INCOMPLETE');
  }

  /**
   * Phase 25 (ADR 0122): the redesigned feed, behind `feed.v2` (FEED_V2_ENABLED by default).
   * @param {{ id: string, publicId: string, collegeId: string }} user
   */
  async function requireFeedV2(user) {
    const on = await flags.isEnabledOr(
      'feed.v2',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.feedV2Enabled ?? false,
    );
    if (!on) throw new ServiceError('FEATURE_DISABLED');
  }

  /**
   * Phase 26: whether `clubs.v1` (club pages, campus follows, members) is on for this user.
   * @param {{ id: string, publicId: string, collegeId: string }} user
   */
  const clubsOn = (user) =>
    flags.isEnabledOr(
      'clubs.v1',
      { userId: user.id, publicId: user.publicId, collegeId: user.collegeId },
      settings.clubsEnabled ?? false,
    );

  /**
   * Phase 26: how staff see clubs: the default of `clubs.v1` (Phase 15B categories and the
   * "hidden" status while it is off).
   * @returns {Promise<{ clubsV1: boolean }>}
   */
  const staffView = async () => ({
    clubsV1: await flags.isEnabledOr('clubs.v1', {}, settings.clubsEnabled ?? false),
  });

  /**
   * Whether this user may ask for (or hold) club access now: active, verified, not past their
   * graduation.
   * @param {string} userId
   */
  async function eligibility(userId) {
    const [facts, graduation] = await Promise.all([
      identity.verificationFacts(userId),
      identity.graduationOf(userId),
    ]);
    return accessEligibility(facts, graduation);
  }

  /** @param {readonly string[]} ids */
  async function collegesOf(ids) {
    const rows = await read((/** @type {any} */ stores) =>
      stores.colleges.byIds([...new Set(ids.filter(Boolean))]),
    );
    return new Map(rows.map((/** @type {any} */ r) => [r.id, r]));
  }

  /**
   * @param {any} club @param {Map<string, any>} colleges
   * @param {{ clubsV1: boolean }} viewerOf  the viewer (Phase 15B categories while clubs.v1 is off)
   */
  const clubSummary = (club, colleges, viewerOf) => ({
    clubId: club.id,
    name: club.name,
    category: shownCategory(club, viewerOf.clubsV1),
    collegeName: club.collegeId ? (colleges.get(club.collegeId)?.name ?? null) : null,
    official: Boolean(club.official),
    logo:
      club.logoKey400 && club.logoKey1080
        ? { w400: media.photoUrl(club.logoKey400), w1080: media.photoUrl(club.logoKey1080) }
        : null,
  });

  /** @param {string | null} url */
  const shown = (url) => {
    if (!url) return null;
    const checked = checkFeedLink(url, { shorteners: settings.shorteners });
    return checked.ok ? { url: checked.url, host: checked.host } : null;
  };

  /** Whether a club can be seen by users. @param {any} club */
  const visible = (club) => club && club.status === 'active' && !club.disabledAt;

  /**
   * Phase 26: whether a club page can be read: active, or unclaimed while clubs.v1 is on
   * (shown with "Claim this page"). Suspended clubs never are.
   * @param {any} club @param {{ clubsV1: boolean }} viewerOf
   */
  const readable = (club, viewerOf) =>
    visible(club) ||
    Boolean(club && viewerOf.clubsV1 && club.status === 'unclaimed' && !club.disabledAt);

  /** Phase 26: the viewer, with clubs.v1 on (FEATURE_DISABLED otherwise). @param {any} ctx */
  async function v1Viewer(ctx) {
    const me = await viewer(ctx);
    if (!me.clubsV1) throw new ServiceError('FEATURE_DISABLED');
    return me;
  }

  /**
   * Phase 26: a club by id, or by slug within my college (clubs.v1). Null when none.
   * @param {string} ref @param {{ collegeId: string, campusId?: string | null, clubsV1: boolean }} me
   */
  async function clubByRef(ref, me) {
    const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
    if (!isId && !me.clubsV1) return null;
    return read((/** @type {any} */ stores) =>
      isId ? stores.clubs.find(ref) : stores.clubs.bySlug(me.collegeId, me.campusId ?? null, ref),
    );
  }

  return {
    viewer,
    eligibility,
    collegesOf,
    clubSummary,
    shown,
    visible,
    readable,
    v1Viewer,
    clubByRef,
    requireActiveProfile,
    requireFeedV2,
    clubsOn,
    staffView,
  };
}
