// @ts-check
import { glob, readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, migrationDirs } from '../../migrations/run.js';
import { DB_HOOK_TIMEOUT_MS, PUBLISHED_VIEWS, startDatabase, TRAINER_VIEWS } from './helpers.js';

const EXPECTED_MIGRATIONS = [
  '20261121000100_platform_roles',
  '20261121000200_platform_schema',
  '20261121001000_identity_schema',
  '20261121002000_profiles_schema',
  '20261121003000_media_schema',
  '20261121004000_safety_schema',
  '20261121005000_matching_schema',
  '20261121006000_chat_schema',
  '20261121007000_notifications_schema',
  '20261121008000_admin_schema',
  '20261121009000_discovery_event_grants',
  '20261122002100_photo_tombstones',
  '20261122003100_upload_photo_key',
  '20261122003200_upload_in_review',
  '20261122100000_identity_banned_emails',
  '20261122100100_upload_review_queue',
  '20261122100200_safety_moderation',
  '20261122100300_admin_auth',
  '20261122100400_platform_consistency_grants',
  '20261123100000_chat_member_settings',
  '20261123100100_admin_sessions',
  '20261123100200_platform_user_data_grants',
  '20261123100300_platform_backup_runs',
  '20261123100400_platform_outbox_notify',
  '20261123100500_identity_invite_codes',
  '20261128100000_platform_pii_access_log',
  '20261128100100_identity_trust',
  '20261128200000_platform_college_short_names',
  '20261128200100_profiles_trust',
  '20261128200200_identity_graduation',
  '20261128300000_safety_path2',
  '20261128300100_identity_banned_phones',
  '20261128300200_platform_path2_user_data_grants',
  '20261129100000_safety_cases',
  '20261129100100_chat_disabled_messages',
  '20261129100200_profiles_disabled_photos',
  '20261129100300_identity_appeal_tokens',
  '20261129100400_platform_cases_user_data_grants',
  '20261129200000_identity_legal',
  '20261129200100_profiles_more_hide_reasons',
  '20261129200200_safety_legal',
  '20261129200300_admin_lawful_requests',
  '20261130100000_safety_request_review',
  '20261201000100_platform_clubs_role',
  '20261201100000_media_upload_purpose',
  '20261201200000_safety_report_targets',
  '20261201300000_clubs_schema',
  '20261201300100_platform_clubs_grants',
  '20261201400000_clubs_post_author_erasure',
  '20261206100000_profiles_v2',
  '20261206100100_profiles_onboarding',
  '20261206100200_profiles_candidates_v2',
  '20261206100300_profiles_upgrade_requirements',
  '20261206100400_safety_profile_scan',
  '20261207100000_discovery_interactions',
  '20261207100100_identity_held_users_view',
  '20261207100200_chat_milestones',
  '20261208100000_matching_like_backlog',
  '20261208100100_discovery_interactions_slot',
  '20261209100000_discovery_taste',
  '20261209100100_discovery_cf',
  '20261210100000_discovery_experiments',
  '20261211100000_safety_active_bans_v',
  '20261212100000_identity_consent_text_version',
  '20261212110000_safety_feature_restrictions',
  '20261212120000_platform_restrictions_user_data_grants',
  '20261212130000_platform_radar_role',
  '20261212140000_radar_schema',
  '20261212140100_platform_radar_grants',
  '20261212150000_matching_active_matches_v',
  '20261213100000_matching_swipe_source',
  '20261213110000_safety_radar_reports',
  '20261214100000_platform_gossip_role',
  '20261214100100_gossip_schema',
  '20261214100200_platform_gossip_grants',
  '20261214100300_profiles_gossip_names_v',
  '20261214100400_safety_gossip_restriction',
  '20261220100000_profiles_privacy',
  '20261221100000_platform_search_role',
  '20261221100100_identity_search_users_v',
  '20261221100100_matching_swipe_source_search',
  '20261221100100_profiles_search_view',
  '20261221100100_safety_search_restriction',
  '20261221100200_platform_search_grants',
  '20261221100300_search_schema',
  '20261221100400_platform_search_consistency',
  '20261222100000_chat_games',
  '20261222100100_platform_chat_games_grants',
  '20261223100000_platform_events_role',
  '20261223100100_identity_events_users_v',
  '20261223100100_safety_events_targets',
  '20261223100200_platform_events_grants',
  '20261223100300_events_schema',
  '20261223100400_platform_events_consistency',
  '20261224100000_media_event_purposes',
  '20261224100100_events_cover_and_documents',
  '20261225100000_profiles_discovery_settings',
  // Phase 29 (Radar 2.0); missing from this list on main (found in Phase 30).
  '20261225100000_radar_presence',
  '20261225100100_platform_campus_clusters_v',
  '20261225110000_radar_campus_areas',
  '20261226100000_identity_deleted_accounts',
  '20261227100000_clubs_likes_follows_saves',
  '20261227100100_events_cover_meta',
  '20261227100200_platform_clubs_feed_v2_grants',
  '20261229100000_platform_campuses',
  '20261229100100_identity_campus',
  '20261229100200_gossip_campus',
  '20261229100300_events_campus',
  '20261229100400_clubs_pages',
  '20261229100500_clubs_member_invites',
  '20261229100600_clubs_claims_handovers',
  '20261229100700_events_club',
  '20261230100000_media_club_cover',
  '20261230100100_clubs_page_images',
  '20261231100000_chat_game_prompt_options_repair',
  '20261231200000_clubs_posts_published_feed_index',
  '20261231200100_chat_conversations_open_created_index',
  // Phase 30: face sign-up (ADRs 0139-0141).
  '20270101100000_identity_face_signup',
  '20270101100100_safety_face_signup',
  '20270101100200_profiles_verified_only',
  '20270101100300_profiles_candidates_v3',
  '20270101100400_identity_face_upgrade',
  '20270101100500_safety_face_template',
  // Phase 32 (ADR 0145): abandoned face checks.
  '20270102100000_safety_face_abandoned',
  // Phase 33: Simple Vouch.
  '20270103100000_notifications_push_updates',
  '20270103100100_media_face_count',
  '20270103100100_profiles_photo_face_count',
  '20270103100200_profiles_simple_rules',
  '20270103100300_matching_liked_item',
  '20270103100400_platform_college_openings',
  '20270103100500_admin_college_openings',
  '20270103100600_identity_waitlist',
  '20270103100700_profiles_simple_active_rule',
  '20270104100000_matching_free_now',
  '20270104100100_chat_meet_here',
  '20270104100200_platform_free_now_grants',
];

/** Every v1 table (excluding partitions), per roadmap Phase 2 Task 5 and the owner's decisions. */
const EXPECTED_TABLES = [
  'admin.admin_users',
  'admin.audit_log',
  'admin.lawful_approvals',
  'admin.lawful_disclosures',
  'admin.lawful_packages',
  'admin.lawful_requests',
  'admin.sessions',
  'chat.conversations',
  'chat.game_nudges',
  'chat.game_prompts',
  'chat.game_settings',
  'chat.games',
  'chat.meet_places',
  'chat.meet_plans',
  'chat.meet_statuses',
  'chat.member_settings',
  'chat.messages',
  'chat.read_cursors',
  'clubs.access_requests',
  'clubs.approved_images',
  'clubs.clubs',
  'clubs.follows',
  'clubs.grants',
  'clubs.guideline_acceptances',
  'clubs.handovers',
  'clubs.interests',
  'clubs.member_invites',
  'clubs.mutes',
  'clubs.pins',
  'clubs.post_edits',
  'clubs.post_images',
  'clubs.post_likes',
  'clubs.post_saves',
  'clubs.posts',
  'discovery.cf_models',
  'discovery.experiment_assignments',
  'discovery.experiments',
  'discovery.fairness_reports',
  'discovery.interactions',
  'discovery.interactions_held',
  'discovery.recs_metrics_daily',
  'discovery.report_marks',
  'discovery.taste_counts',
  'discovery.taste_settings',
  'discovery.taste_summary',
  'discovery.user_vectors',
  'events.address_access_log',
  'events.categories',
  'events.cover_images',
  'events.events',
  'events.host_applications',
  'events.hosts',
  'events.joins',
  'events.localities',
  'events.rating_flags',
  'events.ratings',
  'events.settings',
  'gossip.blocklist_state',
  'gossip.blocklist_terms',
  'gossip.college_nicknames',
  'gossip.college_rules',
  'gossip.nicknames',
  'gossip.posts',
  'gossip.reactions',
  'gossip.reports',
  'gossip.settings',
  'identity.appeal_tokens',
  'identity.auth_sessions',
  'identity.banned_emails',
  'identity.banned_phones',
  'identity.campus_change_requests',
  'identity.consents',
  'identity.deleted_accounts',
  'identity.devices',
  'identity.invite_codes',
  'identity.legal_holds',
  'identity.retained_contacts',
  'identity.security_actions',
  'identity.users',
  'identity.waitlist',
  'matching.free_sessions',
  'matching.free_waves',
  'matching.matches',
  'matching.swipes',
  'media.uploads',
  'notifications.deliveries',
  'notifications.prefs',
  'platform.backup_runs',
  'platform.campus_clusters',
  'platform.campuses',
  'platform.college_openings',
  'platform.colleges',
  'platform.deletion_tasks',
  'platform.feature_flags',
  'platform.inbox',
  'platform.outbox',
  'platform.pii_access_log',
  'profiles.photos',
  'profiles.profile_sections',
  'profiles.profiles',
  'radar.campus_areas',
  'radar.private_zones',
  'radar.settings',
  'safety.appeals',
  'safety.bans',
  'safety.blocks',
  'safety.chat_flags',
  'safety.face_checks',
  'safety.face_links',
  'safety.face_templates',
  'safety.feature_restriction_reports',
  'safety.feature_restrictions',
  'safety.grievances',
  'safety.photo_rejections',
  'safety.reference_photos',
  'safety.reporter_standing',
  'safety.reports',
  'safety.verification_requests',
  'safety.verification_reviews',
  'safety.warnings',
  'search.activity',
  'search.anomalies',
  'search.settings',
];

const SCHEMAS = [
  'admin',
  'chat',
  'events',
  'clubs',
  'discovery',
  'gossip',
  'identity',
  'matching',
  'media',
  'notifications',
  'platform',
  'profiles',
  'radar',
  'safety',
  'search',
];

/** @param {import('postgres').Sql} sql */
async function listTables(sql) {
  const rows = await sql`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND n.nspname = ANY(${SCHEMAS})`;
  return rows.map((row) => row.name).sort();
}

/** @param {import('postgres').Sql} sql */
async function listViews(sql) {
  const rows = await sql`
    SELECT schemaname || '.' || viewname AS name FROM pg_views
    WHERE schemaname = ANY(${SCHEMAS})`;
  return rows.map((row) => row.name).sort();
}

/** @param {import('postgres').Sql} sql */
async function countVouchObjects(sql) {
  const [row] = await sql`
    SELECT
      (SELECT count(*)::int FROM pg_namespace WHERE nspname = ANY(${SCHEMAS})) AS schemas,
      (SELECT count(*)::int FROM pg_roles
        WHERE rolname LIKE 'vouch\\_%' AND rolname <> current_user) AS roles`;
  return row;
}

describe('migrations', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;

  beforeAll(async () => {
    db = await startDatabase({ migrated: false });
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('every migration file declares a down section', async () => {
    const files = [];
    for (const dir of migrationDirs()) {
      for await (const file of glob(`${dir}*.sql`)) files.push(file);
    }
    expect(files).toHaveLength(EXPECTED_MIGRATIONS.length);
    for (const file of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths come from the fixed migration list
      expect(await readFile(file, 'utf8'), file).toMatch(/^-- Down Migration$/m);
    }
  });

  it(
    'applies every migration up, in timestamp order, on an empty database',
    async () => {
      const ran = await migrate({ databaseUrl: db.url, direction: 'up' });

      expect(ran).toEqual(EXPECTED_MIGRATIONS);
      expect(await listTables(db.sql)).toEqual(EXPECTED_TABLES);
      expect(await listViews(db.sql)).toEqual([...PUBLISHED_VIEWS, ...TRAINER_VIEWS].sort());
      expect(await countVouchObjects(db.sql)).toEqual({ schemas: 15, roles: 17 });
    },
    DB_HOOK_TIMEOUT_MS,
  );

  it(
    'reverts every migration down, leaving no schemas or roles behind',
    async () => {
      const ran = await migrate({ databaseUrl: db.url, direction: 'down', count: Infinity });

      expect(ran).toEqual([...EXPECTED_MIGRATIONS].reverse());
      expect(await countVouchObjects(db.sql)).toEqual({ schemas: 0, roles: 0 });
    },
    DB_HOOK_TIMEOUT_MS,
  );

  it(
    'applies every migration up again after a full revert',
    async () => {
      const ran = await migrate({ databaseUrl: db.url, direction: 'up' });

      expect(ran).toEqual(EXPECTED_MIGRATIONS);
      expect(await listTables(db.sql)).toEqual(EXPECTED_TABLES);
      expect(await listViews(db.sql)).toEqual([...PUBLISHED_VIEWS, ...TRAINER_VIEWS].sort());
    },
    DB_HOOK_TIMEOUT_MS,
  );

  it(
    'is a no-op when everything is already applied',
    async () => {
      expect(await migrate({ databaseUrl: db.url, direction: 'up' })).toEqual([]);
    },
    DB_HOOK_TIMEOUT_MS,
  );
});
