// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../src/platform/ids.js';
import {
  DB_HOOK_TIMEOUT_MS,
  MODULE_ROLES,
  PUBLISHED_VIEWS,
  asRole,
  startDatabase,
} from './helpers.js';

const PERMISSION_DENIED = '42501';
const WRITE = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const DISCOVERY = 'vouch_discovery';

/**
 * Narrow access every module role (including discovery since Phase 4) has to the platform event
 * tables. Module roles also hold a column-level SELECT on outbox.id, which has_table_privilege
 * does not count.
 */
const PLATFORM_GRANTS_FOR_MODULES = new Map([
  ['platform.outbox', ['INSERT']],
  ['platform.inbox', ['SELECT', 'INSERT']],
  ['platform.feature_flags', ['SELECT']],
  ['platform.deletion_tasks', ['SELECT', 'INSERT', 'UPDATE']],
]);

/** Extra grants beyond the defaults (Phase 10: admins edit feature flags, ADR 0018). */
const EXTRA_GRANTS = new Map([
  ['admin platform.feature_flags', ['SELECT', 'INSERT', 'UPDATE']],
  // Phase 33: admins set a college's opening date.
  ['admin platform.college_openings', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']],
  // Phase 15A (ADR 0030): modules that decrypt personal data record each read; only admin and
  // safety (lawful requests, appeals, reviews) can read the log. Nobody can edit it.
  ['identity platform.pii_access_log', ['INSERT']],
  ['notifications platform.pii_access_log', ['INSERT']],
  ['safety platform.pii_access_log', ['SELECT', 'INSERT']],
  ['admin platform.pii_access_log', ['SELECT', 'INSERT']],
  // Phase 15B (ADR 0043): clubs logs staff views of a request's proof and coordinator.
  ['clubs platform.pii_access_log', ['INSERT']],
  // Phase 19 (ADR 0073): an admin's reveal of a Gossip author is logged here.
  ['gossip platform.pii_access_log', ['INSERT']],
  // Phase 21 (ADR 0092): the audited anomaly detail view is logged here.
  ['search platform.pii_access_log', ['INSERT']],
  ['events platform.pii_access_log', ['INSERT']],
]);

/** Tables whose rows may be added and purged but never edited. */
// Phase 15B: a post's edit history is kept as written (ADR 0044).
const APPEND_ONLY = new Set(['admin.audit_log', 'clubs.post_edits']);
/** Tables whose rows may only be added: never edited or deleted (Phase 15A, ADR 0036). */
const INSERT_ONLY = new Set(['admin.lawful_disclosures']);

/**
 * The privileges a role is expected to hold on a relation.
 * @param {string} module  The role's own schema, or '' for discovery.
 * @param {string} relation  schema.name
 * @returns {string[]}
 */
function expectedPrivileges(module, relation) {
  const extra = EXTRA_GRANTS.get(`${module} ${relation}`);
  if (extra) return extra;
  if (PUBLISHED_VIEWS.includes(relation)) return ['SELECT'];
  const [schema] = relation.split('.');
  if (schema === module) {
    if (INSERT_ONLY.has(relation)) return ['SELECT', 'INSERT'];
    return APPEND_ONLY.has(relation) ? WRITE.filter((p) => p !== 'UPDATE') : WRITE;
  }
  if (module === 'platform') return [];
  return PLATFORM_GRANTS_FOR_MODULES.get(relation) ?? [];
}

describe('per-module roles', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  /** @type {string[]} */
  let relations;

  beforeAll(async () => {
    db = await startDatabase();
    const rows = await db.sql`
      SELECT n.nspname || '.' || c.relname AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v') AND n.nspname = ANY(${Object.keys(MODULE_ROLES)})`;
    relations = rows.map((row) => row.name);
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('every role holds exactly the expected privileges on every table, partition and view', async () => {
    const roles = [...Object.entries(MODULE_ROLES), ['', DISCOVERY]];
    expect(relations.length).toBeGreaterThan(60);

    for (const [module, role] of roles) {
      const rows = await db.sql`
        SELECT rel, array_remove(ARRAY[
          CASE WHEN has_table_privilege(${role}, rel, 'SELECT') THEN 'SELECT' END,
          CASE WHEN has_table_privilege(${role}, rel, 'INSERT') THEN 'INSERT' END,
          CASE WHEN has_table_privilege(${role}, rel, 'UPDATE') THEN 'UPDATE' END,
          CASE WHEN has_table_privilege(${role}, rel, 'DELETE') THEN 'DELETE' END
        ], NULL) AS privileges
        FROM unnest(${relations}::text[]) AS rel`;
      const actual = Object.fromEntries(rows.map((row) => [row.rel, row.privileges]));
      const expected = Object.fromEntries(
        relations.map((rel) => [rel, expectedPrivileges(module, rel)]),
      );
      expect(actual, role).toEqual(expected);
    }
  });

  it('module roles can read only the outbox id they insert, never payloads', async () => {
    for (const role of [
      ...Object.values(MODULE_ROLES).filter((r) => r !== 'vouch_platform'),
      DISCOVERY,
    ]) {
      const [row] = await db.sql`
        SELECT has_column_privilege(${role}, 'platform.outbox', 'id', 'SELECT') AS id,
               has_column_privilege(${role}, 'platform.outbox', 'payload', 'SELECT') AS payload`;
      expect(row, role).toEqual({ id: true, payload: false });
    }
  });

  it('roles cannot log in, are not superusers and cannot create objects', async () => {
    const roles = [...Object.values(MODULE_ROLES), DISCOVERY, 'vouch_views'];
    const rows = await db.sql`
      SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb,
        (SELECT bool_or(has_schema_privilege(rolname, s, 'CREATE'))
           FROM unnest(${Object.keys(MODULE_ROLES)}::text[]) AS s) AS can_create
      FROM pg_roles WHERE rolname = ANY(${roles})`;

    expect(rows).toHaveLength(roles.length);
    for (const row of rows) {
      expect(row, row.rolname).toMatchObject({
        rolcanlogin: false,
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        can_create: false,
      });
    }
  });

  it('the matching role cannot write chat.messages', async () => {
    await expect(
      asRole(
        db.sql,
        MODULE_ROLES.matching,
        (tx) => tx`
        INSERT INTO chat.messages (conversation_id, seq, sender_id, client_msg_id, body)
        VALUES (${uuidv7()}, 1, ${uuidv7()}, ${uuidv7()}, 'x')`,
      ),
    ).rejects.toMatchObject({ code: PERMISSION_DENIED });
  });

  it('the matching role can write its own tables and emit events', async () => {
    const [a, b] = [uuidv7(), uuidv7()];
    await asRole(db.sql, MODULE_ROLES.matching, async (tx) => {
      await tx`INSERT INTO matching.swipes (swiper_id, target_id, direction) VALUES (${a}, ${b}, 1)`;
      await tx`INSERT INTO platform.outbox (name, version, payload) VALUES ('match.created.v1', 1, '{}')`;
    });
  });

  it('the matching role cannot read the outbox it writes to', async () => {
    await expect(
      asRole(db.sql, MODULE_ROLES.matching, (tx) => tx`SELECT * FROM platform.outbox`),
    ).rejects.toMatchObject({ code: PERMISSION_DENIED });
  });

  it.each(PUBLISHED_VIEWS)('the discovery role can read %s', async (view) => {
    const [schema, name] = view.split('.');
    await asRole(db.sql, DISCOVERY, (tx) => tx`SELECT * FROM ${tx(schema)}.${tx(name)} LIMIT 1`);
  });

  it.each([
    'profiles.profiles',
    'matching.swipes',
    'safety.blocks',
    'identity.users',
    'platform.colleges',
  ])('the discovery role cannot read base table %s', async (table) => {
    const [schema, name] = table.split('.');
    await expect(
      asRole(db.sql, DISCOVERY, (tx) => tx`SELECT * FROM ${tx(schema)}.${tx(name)} LIMIT 1`),
    ).rejects.toMatchObject({ code: PERMISSION_DENIED });
  });

  it('the admin role cannot edit the append-only audit log', async () => {
    await expect(
      asRole(db.sql, MODULE_ROLES.admin, (tx) => tx`UPDATE admin.audit_log SET action = 'x.y'`),
    ).rejects.toMatchObject({ code: PERMISSION_DENIED });
  });

  it('lawful disclosures can only be added: not edited or deleted, not even by the owner', async () => {
    for (const sql of [
      (/** @type {any} */ tx) => tx`UPDATE admin.lawful_disclosures SET watermark = 'x'`,
      (/** @type {any} */ tx) => tx`DELETE FROM admin.lawful_disclosures`,
    ]) {
      await expect(asRole(db.sql, MODULE_ROLES.admin, sql)).rejects.toMatchObject({
        code: PERMISSION_DENIED,
      });
    }
    // The trigger stops even the table owner (a migration or a superuser session).
    const [request] = await db.sql`INSERT INTO admin.lawful_requests
        (id, subject_user_id, authority, reference, legal_basis, scope, requested_by)
      VALUES (gen_random_uuid(), gen_random_uuid(), 'a', 'r', 'b', '{account}', gen_random_uuid())
      RETURNING id`;
    await db.sql`INSERT INTO admin.lawful_disclosures (id, request_id, watermark, package_sha256, expires_at)
      VALUES (gen_random_uuid(), ${request.id}, 'w', ${'0'.repeat(64)}, now() + interval '1 hour')`;
    await expect(db.sql`DELETE FROM admin.lawful_disclosures`).rejects.toThrow(/append-only/);
  });
});
