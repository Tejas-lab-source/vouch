// @ts-check
import { startTestPostgres } from '@vouch/config/test/containers';
import postgres from 'postgres';
import { migrate } from '../../migrations/run.js';

/** Generous timeout for hooks that start a container and run migrations. */
export const DB_HOOK_TIMEOUT_MS = 180_000;

/** Module roles created by the migrations (discovery reads views only). */
export const MODULE_ROLES = /** @type {const} */ ({
  platform: 'vouch_platform',
  identity: 'vouch_identity',
  profiles: 'vouch_profiles',
  media: 'vouch_media',
  clubs: 'vouch_clubs',
  radar: 'vouch_radar',
  gossip: 'vouch_gossip',
  search: 'vouch_search',
  events: 'vouch_events',
  safety: 'vouch_safety',
  matching: 'vouch_matching',
  chat: 'vouch_chat',
  notifications: 'vouch_notifications',
  admin: 'vouch_admin',
});

export const PUBLISHED_VIEWS = [
  'identity.active_users_v',
  'identity.held_users_v',
  'identity.events_users_v',
  'identity.search_users_v',
  // Phase 30 (ADR 0139): the one "student verified" rule for SQL readers.
  'identity.student_status_v',
  'matching.active_matches_v',
  'matching.like_backlog_v',
  'matching.likes_in_v',
  'matching.seen_v',
  'platform.campus_clusters_v',
  // Phase 26: campuses of active colleges.
  'platform.campuses_v',
  // Phase 33: college opening dates.
  'platform.college_openings_v',
  'platform.colleges_v',
  'profiles.candidates_v',
  'profiles.gossip_names_v',
  'profiles.search_people_v',
  'profiles.visibility_v',
  'safety.active_bans_v',
  'safety.active_feature_restrictions_v',
  'safety.block_pairs_v',
  'safety.events_face_passed_v',
  'safety.events_upheld_event_reports_v',
  'safety.events_upheld_reports_v',
];

/** Views only the nightly trainer role reads (Phase 17, Stage 3, ADR 0061): not published to the module roles. */
export const TRAINER_VIEWS = ['discovery.training_events_v', 'discovery.training_profiles_v'];

/**
 * @typedef {object} TestDatabase
 * @property {string} url  Superuser URL (the role that ran the migrations).
 * @property {import('postgres').Sql} sql  Superuser client.
 * @property {() => Promise<void>} stop  Closes the client and removes the container.
 */

/**
 * Starts Postgres 17 and applies every migration.
 * @param {{ migrated?: boolean }} [options]  `migrated: false` skips the migrations.
 * @returns {Promise<TestDatabase>}
 */
export async function startDatabase({ migrated = true } = {}) {
  const pg = await startTestPostgres();
  if (migrated) await migrate({ databaseUrl: pg.url, direction: 'up' });
  const sql = postgres(pg.url, { max: 4, connect_timeout: 10, onnotice: () => {} });
  return {
    url: pg.url,
    sql,
    stop: async () => {
      await sql.end({ timeout: 5 });
      await pg.stop();
    },
  };
}

const ROLLBACK = Symbol('rollback');

/**
 * Runs `fn` in a transaction as `role`, then always rolls back.
 * Errors thrown by `fn` (for example permission denied) propagate to the caller.
 * @template T
 * @param {import('postgres').Sql} sql
 * @param {string} role  One of the vouch_* roles.
 * @param {(tx: import('postgres').TransactionSql) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function asRole(sql, role, fn) {
  if (!/^vouch_[a-z]+$/.test(role)) throw new Error(`unexpected role name: ${role}`);
  /** @type {T | undefined} */
  let result;
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE ${role}`);
      result = await fn(tx);
      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  return /** @type {T} */ (result);
}
