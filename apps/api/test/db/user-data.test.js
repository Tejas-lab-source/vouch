// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { USER_DATA } from '../../src/platform/jobs/consistency.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

/** Columns that hold a user's internal id, by name. */
const USER_COLUMN =
  /^(user_id|sender_id|blocker_id|blocked_id|swiper_id|target_id|user_low|user_high|reporter_id|liker_id|inviter_id|invitee_id)$/;

/**
 * Columns that name a user but are not the user's own data, so they are erased differently or
 * kept deliberately (each with its reason).
 */
const EXEMPT = new Map([
  // Identity keeps the account row itself (status deleted, no email kept).
  ['identity.devices.user_id', 'revoked at deletion; purged by identity retention after 30 days'],
  ['identity.auth_sessions.user_id', 'revoked at deletion; purged after 30 days'],
  ['identity.consents.user_id', 'proof of consent, kept for the legal record (DPDP)'],
  [
    'identity.security_actions.user_id',
    'single-use links that expire in 24 h; purged with sessions',
  ],
  // Safety keeps moderation records (ADR 0020).
  ['safety.reports.reporter_id', 'moderation record, evidence deleted 1 year after close'],
  ['safety.reports.target_id', 'moderation record, evidence deleted 1 year after close'],
  ['safety.bans.user_id', 'an active ban stays so the account cannot come back'],
  // Phase 15A, Stage 5 (ADRs 0036, 0037)
  ['identity.legal_holds.user_id', 'a legal hold is a legal record; it is what defers erasure'],
  [
    'identity.retained_contacts.user_id',
    'contact data kept after deletion for LEGAL_RETENTION_DAYS (IT Rules 3(1)(h)), then purged',
  ],
  // Account deletion frees the email at once (owner decision, 2026-12-12).
  [
    'identity.deleted_accounts.user_id',
    'the email HMAC (no address) of a deleted account, so a later ban can still block it',
  ],
  // Phase 26: a pending campus change is withdrawn at deletion; the rows go with the account.
  [
    'identity.campus_change_requests.user_id',
    'campus names only; pending ones are withdrawn at deletion, all go when the account is erased',
  ],
  // Phase 15A, Stage 4 (ADRs 0033–0035)
  ['identity.appeal_tokens.user_id', '30-minute appeal-only tokens; purged by identity retention'],
  ['safety.appeals.user_id', 'moderation record of a ban appeal, kept with the ban'],
  [
    'safety.chat_flags.sender_id',
    'moderation record; dismissed context cleared after 30 days, all decided flags after 1 year',
  ],
  // Phase 15B (ADR 0043): who could post for a club stays with the club's posts for
  // LEGAL_RETENTION_DAYS (posts are anonymous to users, known to Vouch), then is purged.
  [
    'clubs.grants.user_id',
    'club access record kept with the posts for LEGAL_RETENTION_DAYS, then purged',
  ],
  [
    'clubs.access_requests.user_id',
    'kept only for a request that became a grant (same period); others erased at deletion',
  ],
  [
    'events.ratings.user_id',
    'ratings are kept for host safety (ADR 0111); the free-text note is erased with the account',
  ],
  [
    'events.address_access_log.user_id',
    'who opened a private address is kept for safety investigations (ADR 0107), then purged',
  ],
  [
    'safety.face_templates.user_id',
    'face vectors kept only while a ban is active (ban evasion); deleted on unban',
  ],
]);

/**
 * Phase 14 invariant (deletion erases everywhere): every column that holds a user id in a
 * module schema is either checked by the nightly consistency job for deleted accounts
 * (`USER_DATA`) or exempt with a reason. A new table cannot silently keep a deleted user's
 * data.
 */
describe('user data coverage of the consistency check', () => {
  /** @type {Awaited<ReturnType<typeof startDatabase>>} */
  let db;
  beforeAll(async () => {
    db = await startDatabase();
  }, DB_HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('every user-id column is in USER_DATA or exempt with a reason', async () => {
    const columns = await db.sql`SELECT c.table_schema, c.table_name, c.column_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema', 'platform', 'admin',
          'public')
        AND t.table_type = 'BASE TABLE'
      ORDER BY 1, 2, 3`;
    const checked = new Set(USER_DATA.map(([table, column]) => `${table}.${column}`));
    const found = columns
      .filter((c) => USER_COLUMN.test(c.column_name))
      .map((c) => `${c.table_schema}.${c.table_name}.${c.column_name}`)
      // Partitions of a checked table inherit its check.
      .filter((name) => !/_p\d+\.|_y\d{4}m\d{2}\./.test(name));
    const uncovered = found.filter((name) => !checked.has(name) && !EXEMPT.has(name));
    expect(uncovered).toEqual([]);
    // The lists name only real columns.
    for (const name of [...checked, ...EXEMPT.keys()]) expect(found).toContain(name);
  });
});
