// @ts-check
/**
 * Phase 27, Stage 3: the one list of runtime flags.
 *
 * Every key the API reads with `flags.isEnabledOr(key, subject, default)` is listed here with the
 * env var that supplies its default (or none, for flags whose default is fixed in code). The
 * admin Flags page lists these, so staff can see and switch a flag that has never been saved, and
 * `test/platform/flag-registry.test.js` fails when a new `isEnabledOr` key is not listed.
 *
 * How a flag resolves (unchanged): a stored flag row wins; with no row, the env var below; with
 * neither, `fallback`. See docs/ops/flags.md for owners, production and staging values, and when
 * each flag can be removed.
 */

/**
 * @typedef {object} FlagDefinition
 * @property {string} key the flag key read by `isEnabledOr`
 * @property {string | null} env the env var (in packages/contracts/src/env.js) that sets the
 *   default while no flag is stored; null when the default is fixed in code
 * @property {boolean} fallback the default when neither a stored flag nor the env var applies
 */

/** Phase 33: the new flags, all off by default. */
export const SIMPLE_FLAGS = Object.freeze([
  'onboarding.simple.v1',
  'nav.simple.v1',
  'chat.starters.v1',
  'likes.target.v1',
  'swipe.undo.v1',
  'launch.waitlist.v1',
]);

/** Phase 34: Free now and Meet here, both off by default (no env var). */
export const FREE_NOW_FLAGS = Object.freeze(['free_now.v1', 'meet_here.v1']);

/** @type {readonly FlagDefinition[]} */
export const FLAG_REGISTRY = Object.freeze([
  // Phase 30 (ADR 0138): the stored flag alone never turns face sign-up on; see face-signup.js.
  { key: 'auth.face_signup.v1', env: 'FACE_SIGNUP_ENABLED', fallback: false },
  { key: 'chat.games.nudges', env: 'CHAT_GAMES_NUDGES_ENABLED', fallback: false },
  { key: 'chat.games.v1', env: 'CHAT_GAMES_ENABLED', fallback: false },
  { key: 'club.feed', env: 'FEED_ENABLED', fallback: false },
  { key: 'clubs.v1', env: 'CLUBS_ENABLED', fallback: false },
  { key: 'college_hub.v1', env: 'COLLEGE_HUB_ENABLED', fallback: false },
  { key: 'discovery.clusters.v1', env: 'DISCOVERY_CLUSTERS_ENABLED', fallback: false },
  { key: 'discovery.college_filter.v1', env: 'DISCOVERY_COLLEGE_FILTER_ENABLED', fallback: false },
  { key: 'events.private_venues', env: 'EVENTS_PRIVATE_VENUES_ENABLED', fallback: false },
  { key: 'events.trips', env: 'EVENTS_TRIPS_ENABLED', fallback: false },
  { key: 'events.v1', env: 'EVENTS_ENABLED', fallback: false },
  { key: 'feed.v2', env: 'FEED_V2_ENABLED', fallback: false },
  { key: 'gossip.v1', env: 'GOSSIP_ENABLED', fallback: false },
  { key: 'onboarding.v2', env: 'ONBOARDING_V2_ENABLED', fallback: false },
  { key: 'profile.privacy.v1', env: 'PROFILE_PRIVACY_ENABLED', fallback: false },
  { key: 'radar.v1', env: 'RADAR_ENABLED', fallback: false },
  { key: 'recs.cf', env: null, fallback: false },
  { key: 'recs.experiments', env: null, fallback: true },
  { key: 'recs.learning', env: null, fallback: false },
  { key: 'recs.ranking.v1', env: null, fallback: true },
  { key: 'recs.tracking', env: 'RECS_TRACKING_ENABLED', fallback: true },
  { key: 'search.cross_college', env: 'SEARCH_CROSS_COLLEGE_ENABLED', fallback: false },
  { key: 'search.v1', env: 'SEARCH_ENABLED', fallback: false },
  // Phase 33 "Simple Vouch": off unless staff turn them on in Admin (no env default, so no
  // production setting changes). Off means today's behaviour.
  ...SIMPLE_FLAGS.map((key) => ({ key, env: null, fallback: false })),
  ...FREE_NOW_FLAGS.map((key) => ({ key, env: null, fallback: false })),
]);

/**
 * The server default of every registered flag for this config: the env var when set, else the
 * fallback. Used by the admin Flags page for flags that have no stored row.
 * @param {Record<string, unknown>} config the loaded config
 * @returns {Record<string, boolean>}
 */
export function flagDefaults(config) {
  /** @type {Record<string, boolean>} */
  const out = {};
  for (const flag of FLAG_REGISTRY) {
    const value = flag.env ? config[flag.env] : undefined;
    out[flag.key] = typeof value === 'boolean' ? value : flag.fallback;
  }
  return out;
}
