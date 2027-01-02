// @ts-check

const DAY_MS = 24 * 3600 * 1000;
/** Events are delivered asynchronously: rows younger than this are not yet violations. */
const SETTLE_MS = 15 * 60 * 1000;
export const CONSISTENCY_CRON = '37 4 * * *';

/**
 * Tables that must hold nothing of a user once their deletion has been processed, with the
 * column naming the user (matches are anonymised, never deleted, and are checked by id).
 * Reports and active bans are kept on purpose (moderation records and ban evasion).
 */
export const USER_DATA = Object.freeze([
  ['profiles.profiles', 'user_id'],
  ['profiles.photos', 'user_id'],
  ['profiles.profile_sections', 'user_id'],
  ['media.uploads', 'user_id'],
  ['safety.blocks', 'blocker_id'],
  ['safety.blocks', 'blocked_id'],
  ['safety.verification_reviews', 'user_id'],
  ['safety.photo_rejections', 'user_id'],
  ['safety.reference_photos', 'user_id'],
  ['safety.face_checks', 'user_id'],
  ['safety.face_links', 'user_id'],
  ['safety.warnings', 'user_id'],
  ['safety.feature_restrictions', 'user_id'],
  // Phase 18 (ADR 0070)
  ['radar.settings', 'user_id'],
  ['radar.private_zones', 'user_id'],
  // Phase 19 (ADR 0076). `gossip.posts` is not listed: a post under a legal hold outlives a
  // deleted account by design.
  ['gossip.reactions', 'user_id'],
  ['gossip.settings', 'user_id'],
  ['gossip.reports', 'reporter_id'],
  // Phase 21 (ADR 0092)
  ['search.settings', 'user_id'],
  ['search.activity', 'user_id'],
  ['search.anomalies', 'user_id'],
  // Phase 23 (ADR 0111): hosts, applications, join requests and settings are erased; the
  // ratings and address-access log are kept (see the user-data exemptions).
  ['events.hosts', 'user_id'],
  ['events.host_applications', 'user_id'],
  ['events.joins', 'user_id'],
  ['events.settings', 'user_id'],
  ['safety.reporter_standing', 'user_id'],
  ['safety.verification_requests', 'user_id'],
  ['matching.swipes', 'swiper_id'],
  ['matching.swipes', 'target_id'],
  ['matching.matches', 'user_low'],
  ['matching.matches', 'user_high'],
  ['chat.conversations', 'user_low'],
  ['chat.conversations', 'user_high'],
  ['chat.messages', 'sender_id'],
  ['chat.read_cursors', 'user_id'],
  ['chat.member_settings', 'user_id'],
  // Phase 22
  ['chat.games', 'inviter_id'],
  ['chat.games', 'invitee_id'],
  ['chat.game_settings', 'user_id'],
  ['chat.game_nudges', 'user_id'],
  // Phase 34: Meet here statuses; Free now hours and waves.
  ['chat.meet_statuses', 'user_id'],
  ['matching.free_sessions', 'user_id'],
  ['matching.free_waves', 'sender_id'],
  ['matching.free_waves', 'target_id'],
  ['notifications.prefs', 'user_id'],
  ['notifications.deliveries', 'user_id'],
  // Phase 15B (ADR 0043)
  ['clubs.guideline_acceptances', 'user_id'],
  ['clubs.mutes', 'user_id'],
  ['clubs.interests', 'user_id'],
  // Phase 25 (ADRs 0123, 0124, 0128)
  ['clubs.post_likes', 'user_id'],
  ['clubs.post_saves', 'user_id'],
  ['clubs.follows', 'user_id'],
  // Phase 16 (ADR 0054)
  ['discovery.interactions', 'user_id'],
  ['discovery.interactions', 'target_id'],
  ['discovery.interactions_held', 'user_id'],
  ['discovery.interactions_held', 'target_id'],
  // Phase 17, Stage 2 (ADR 0060): what was learned from a student's swipes goes with the account.
  ['discovery.taste_counts', 'user_id'],
  ['discovery.taste_summary', 'user_id'],
  ['discovery.taste_settings', 'user_id'],
  ['discovery.user_vectors', 'user_id'],
  // Phase 17, Stage 4 (ADR 0062): experiment assignments and reporter marks.
  ['discovery.experiment_assignments', 'user_id'],
  ['discovery.report_marks', 'reporter_id'],
]);

/**
 * The nightly consistency check (roadmap Phase 10, task 4). It runs as `vouch_platform`, which
 * has column-level SELECT on ids and timestamps only, and counts:
 * - `matches_without_conversation`: active matches older than 15 minutes with no conversation
 * - `conversations_without_match`: conversations whose match does not exist
 * - `deleted_users_with_data`: accounts deleted more than 24 h ago that still have rows
 * - `deletions_overdue`: (account, module) erasures not finished within 24 h
 * Each count is a gauge `vouch_consistency_violations{check}`; any count above 0 is logged as
 * an error (the alert).
 * @param {{
 *   db: import('../db.js').Database,
 *   logger: import('pino').Logger,
 *   metrics: { setGauge: (name: string, help: string, labels: Record<string, string>, value: number) => void },
 *   clock: { now: () => Date },
 *   subscriptions: Map<string, readonly string[]>,
 * }} deps
 */
export function createConsistencyCheck({ db, logger, metrics, clock, subscriptions }) {
  return async function consistencyCheck() {
    const now = clock.now().getTime();
    const settled = new Date(now - SETTLE_MS);
    const deletedBefore = new Date(now - DAY_MS);
    const deletionConsumers = [...(subscriptions.get('user.deleted.v1') ?? [])];
    const counts = await db.read('platform', async (tx) => {
      const n = (/** @type {any[]} */ rows) => Number(rows[0]?.n ?? 0);
      const matchesWithout = n(
        await tx`SELECT count(*)::int AS n FROM matching.matches m
          WHERE m.unmatched_at IS NULL AND m.anonymised_at IS NULL AND m.created_at < ${settled}
            AND NOT EXISTS (SELECT 1 FROM chat.conversations c WHERE c.id = m.id)`,
      );
      const conversationsWithout = n(
        await tx`SELECT count(*)::int AS n FROM chat.conversations c
          WHERE NOT EXISTS (SELECT 1 FROM matching.matches m WHERE m.id = c.id)`,
      );
      let deletedWithData = 0;
      for (const [table, column] of USER_DATA) {
        deletedWithData += n(
          await tx.unsafe(
            `SELECT count(DISTINCT u.id)::int AS n FROM identity.users u
              WHERE u.status = 'deleted' AND u.deleted_at < $1
                AND EXISTS (SELECT 1 FROM ${table} t WHERE t.${column} = u.id)`,
            [deletedBefore],
          ),
        );
      }
      const overdue = n(
        await tx`SELECT count(*)::int AS n FROM identity.users u
          CROSS JOIN unnest(${deletionConsumers}::text[]) AS m(module)
          WHERE u.status = 'deleted' AND u.deleted_at < ${deletedBefore}
            AND NOT EXISTS (SELECT 1 FROM platform.deletion_tasks d
              WHERE d.user_id = u.id AND d.module = m.module AND d.completed_at IS NOT NULL)`,
      );
      return {
        matches_without_conversation: matchesWithout,
        conversations_without_match: conversationsWithout,
        deleted_users_with_data: deletedWithData,
        deletions_overdue: overdue,
      };
    });
    for (const [check, value] of Object.entries(counts)) {
      metrics.setGauge(
        'vouch_consistency_violations',
        'Cross-module invariant violations found by the nightly check.',
        { check },
        value,
      );
    }
    const violations = Object.entries(counts).filter(([, value]) => value > 0);
    if (violations.length > 0) {
      logger.error({ counts }, 'consistency check found violations');
    } else {
      logger.info({ counts }, 'consistency check passed');
    }
    return counts;
  };
}
