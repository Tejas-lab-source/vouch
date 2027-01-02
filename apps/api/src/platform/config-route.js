// @ts-check
import { AGE, getConfig, MESSAGE_BODY } from '@vouch/contracts';
import { contractRoute } from './routes.js';

const BIO_MAX_LENGTH = 500;

/**
 * `GET /v1/config` (Phase 10): what a client needs at start-up and on `config.changed` — the
 * supported app versions, the privacy notice version, flags evaluated for the caller, the
 * caller's college, client-side limits and the registered section types. Works signed out.
 * @param {{
 *   config: import('./config.js').Config,
 *   db: import('./db.js').Database,
 *   flags: { evaluateAll: (subject: import('./flags.js').FlagSubject) => Promise<Record<string, boolean>>, isEnabledOr?: (key: string, subject: import('./flags.js').FlagSubject, fallback: boolean) => Promise<boolean> },
 *   faceSignup?: (subject?: import('./flags.js').FlagSubject) => Promise<{ available: boolean, phoneRequired?: boolean }>,
 *   opening?: Pick<import('./opening.js').Opening, 'forUser'>,
 *   apis: Map<string, any>,
 *   sections: Map<string, unknown>,
 * }} deps
 */
export function configRoute({ config, db, flags, faceSignup, opening, apis, sections }) {
  const identity = apis.get('identity');
  const profiles = apis.get('profiles');

  /** @param {string} collegeId */
  const collegeOf = async (collegeId) => {
    const [row] = await db.read(
      'platform',
      (tx) => tx`SELECT c.id, c.name, c.cluster_id, k.name AS cluster_name
        FROM platform.colleges_v c
        LEFT JOIN platform.campus_clusters k ON k.id = c.cluster_id
        WHERE c.id = ${collegeId}`,
    );
    return row
      ? {
          id: row.id,
          name: row.name,
          clusterId: row.clusterId,
          clusterName: row.clusterName ?? null,
        }
      : null;
  };

  /** Active colleges for the Path 2 sign-up picker (Phase 15A). */
  const colleges = async () =>
    (
      await db.read(
        'platform',
        (tx) => tx`SELECT id, name, short_name FROM platform.colleges_v ORDER BY name LIMIT 1000`,
      )
    ).map((row) => ({ id: row.id, name: row.name, shortName: row.shortName ?? null }));

  /**
   * Stored flags, plus `club.feed` (Phase 15B, owner decision D1) and `recs.tracking` (Phase 16,
   * owner decision D5), which are always present: the stored flag decides, or the env default
   * (`FEED_ENABLED`, `RECS_TRACKING_ENABLED`) when none is stored.
   * @param {import('./flags.js').FlagSubject} subject
   */
  const evaluated = async (subject) => {
    // Phase 30 (ADR 0138, owner correction A1): the combined check, never the raw stored flag.
    const face = faceSignup ? (await faceSignup(subject)).available : false;
    return {
      ...(await flags.evaluateAll(subject)),
      'auth.face_signup.v1': face,
      // Sign-up with an ID card instead of a college email (ID_CARD_FALLBACK). Off while the SMS or
      // face service is not set up, so the clients hide the option instead of failing at its end.
      // Phase 30 (owner decision 4): hidden while face sign-up is available; the student ID is
      // then uploaded later, from an active face account.
      'auth.id_card': face ? false : (config.ID_CARD_FALLBACK ?? true),
      'club.feed': flags.isEnabledOr
        ? await flags.isEnabledOr('club.feed', subject, config.FEED_ENABLED ?? false)
        : false,
      // Phase 18 (ADR 0067): Radar is off unless a stored flag (allowlist rollout) or RADAR_ENABLED
      // turns it on; the kill switch is the same flag.
      'radar.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('radar.v1', subject, config.RADAR_ENABLED ?? false)
        : false,
      // Phase 19 (ADR 0072): Gossip is off unless a stored flag or GOSSIP_ENABLED turns it on; the
      // kill switch is the same flag.
      'gossip.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('gossip.v1', subject, config.GOSSIP_ENABLED ?? false)
        : false,
      // Phase 21 (ADR 0087): People Search and its cross-college widening are off unless a stored
      // flag (allowlist rollout) or the env default turns them on; the kill switches are the flags.
      'search.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('search.v1', subject, config.SEARCH_ENABLED ?? false)
        : false,
      'search.cross_college': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'search.cross_college',
            subject,
            config.SEARCH_CROSS_COLLEGE_ENABLED ?? false,
          )
        : false,
      // Phase 22 (ADR 0095): chat games and their nudges are off unless a stored flag (allowlist
      // rollout) or the env default turns them on; the kill switches are the flags.
      'chat.games.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('chat.games.v1', subject, config.CHAT_GAMES_ENABLED ?? false)
        : false,
      'chat.games.nudges': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'chat.games.nudges',
            subject,
            config.CHAT_GAMES_NUDGES_ENABLED ?? false,
          )
        : false,
      // Phase 23 (ADR 0104): Events and its two high-risk tiers. All off unless a stored flag or the
      // env default turns them on; the flags are the kill switches.
      'events.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('events.v1', subject, config.EVENTS_ENABLED ?? false)
        : false,
      'events.private_venues': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'events.private_venues',
            subject,
            config.EVENTS_PRIVATE_VENUES_ENABLED ?? false,
          )
        : false,
      'events.trips': flags.isEnabledOr
        ? await flags.isEnabledOr('events.trips', subject, config.EVENTS_TRIPS_ENABLED ?? false)
        : false,
      // Phase 20 (ADR 0080): choosing and changing profile privacy; enforcement is not gated.
      'profile.privacy.v1': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'profile.privacy.v1',
            subject,
            config.PROFILE_PRIVACY_ENABLED ?? false,
          )
        : (config.PROFILE_PRIVACY_ENABLED ?? false),
      // Phase 24 (ADRs 0113 to 0120): off unless a stored flag or the env default turns them on.
      'discovery.clusters.v1': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'discovery.clusters.v1',
            subject,
            config.DISCOVERY_CLUSTERS_ENABLED ?? false,
          )
        : false,
      'discovery.college_filter.v1': flags.isEnabledOr
        ? await flags.isEnabledOr(
            'discovery.college_filter.v1',
            subject,
            config.DISCOVERY_COLLEGE_FILTER_ENABLED ?? false,
          )
        : false,
      'onboarding.v2': flags.isEnabledOr
        ? await flags.isEnabledOr('onboarding.v2', subject, config.ONBOARDING_V2_ENABLED ?? false)
        : false,
      // Phase 25 (ADR 0122): the redesigned feed (off by default).
      'feed.v2': flags.isEnabledOr
        ? await flags.isEnabledOr('feed.v2', subject, config.FEED_V2_ENABLED ?? false)
        : false,
      // Phase 26: College Hub and College Clubs (off by default in production).
      'college_hub.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('college_hub.v1', subject, config.COLLEGE_HUB_ENABLED ?? false)
        : false,
      'clubs.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('clubs.v1', subject, config.CLUBS_ENABLED ?? false)
        : false,
      // Phase 33: the "Simple Vouch" flags (off unless a stored flag turns them on).
      'onboarding.simple.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('onboarding.simple.v1', subject, false)
        : false,
      'nav.simple.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('nav.simple.v1', subject, false)
        : false,
      'chat.starters.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('chat.starters.v1', subject, false)
        : false,
      'likes.target.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('likes.target.v1', subject, false)
        : false,
      'swipe.undo.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('swipe.undo.v1', subject, false)
        : false,
      'launch.waitlist.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('launch.waitlist.v1', subject, false)
        : false,
      // Phase 34: Free now and Meet here (off unless a stored flag turns them on).
      'free_now.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('free_now.v1', subject, false)
        : false,
      'meet_here.v1': flags.isEnabledOr
        ? await flags.isEnabledOr('meet_here.v1', subject, false)
        : false,
      // Phase 16 (ADR 0054, owner decision D5): the clients stop sending signals when it is off.
      'recs.tracking': flags.isEnabledOr
        ? await flags.isEnabledOr('recs.tracking', subject, config.RECS_TRACKING_ENABLED ?? true)
        : false,
    };
  };

  /** @param {import('fastify').FastifyInstance} app */
  return async (app) => {
    app.route(
      contractRoute(getConfig, async (request) => {
        const actor = /** @type {any} */ (request).user ?? null;
        const user =
          actor?.audience === 'vouch:user' ? await identity?.getUser(actor.userId) : null;
        const appVersion = request.headers['x-app-version'];
        const platform = request.headers['x-platform'];
        return {
          minSupportedVersion: config.APP_MIN_SUPPORTED_VERSION,
          latestVersion: config.APP_LATEST_VERSION,
          privacyNoticeVersion: config.PRIVACY_NOTICE_VERSION,
          supportEmail: config.SUPPORT_EMAIL,
          flags: await evaluated({
            ...(user
              ? { userId: user.id, publicId: user.publicId, collegeId: user.collegeId }
              : {}),
            ...(typeof appVersion === 'string' ? { appVersion } : {}),
            ...(platform === 'ios' || platform === 'android' || platform === 'web'
              ? { platform }
              : {}),
          }),
          ...(await (async () => {
            const college = user ? await collegeOf(user.collegeId) : null;
            return {
              college: college
                ? { id: college.id, name: college.name, clusterId: college.clusterId }
                : null,
              // Phase 24 (ADR 0113): the home cluster's name and the daily switch limit. Never
              // how many people are in a cluster.
              discovery: {
                homeClusterName: college?.clusterName ?? null,
                clusterSwitchesPerDay: config.DISCOVERY_CLUSTER_SWITCH_PER_DAY ?? 10,
              },
            };
          })()),
          // Phase 33, Stage 6: the college's opening date while it is still ahead.
          ...(user && opening
            ? await (async () => {
                const opensAt = await opening.forUser(user.id);
                return { opening: opensAt ? { opensAt: opensAt.toISOString() } : null };
              })()
            : {}),
          // Phase 31 (ADR 0144): whether the face sign-up starts with a phone step.
          faceSignup: { phoneRequired: config.FACE_SIGNUP_PHONE_REQUIRED !== false },
          gossipName: config.GOSSIP_DISPLAY_NAME ?? 'Gossip',
          limits: {
            minPhotos: profiles?.minApprovedPhotos ?? 2,
            maxPhotos: config.PHOTOS_MAX,
            maxUploadBytes: config.UPLOAD_MAX_BYTES,
            messageMaxLength: MESSAGE_BODY.MAX,
            bioMaxLength: BIO_MAX_LENGTH,
            minAge: AGE.MIN,
            maxAge: AGE.MAX,
          },
          sectionTypes: [...sections.keys()],
          ...(user ? {} : { colleges: await colleges() }),
        };
      }),
    );
  };
}
