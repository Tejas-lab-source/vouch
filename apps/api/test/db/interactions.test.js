// @ts-check
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSeedData } from '../../scripts/seed.js';
import { createDiscoveryStores } from '../../src/modules/discovery/adapters/pg/stores.js';
import { makeInteractions } from '../../src/modules/discovery/application/interactions.js';
import { asRole, DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

const DAY = 86_400_000;

/** @param {Date} d */
const monthOf = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
/** @param {Date} start */
const nameOf = (start) =>
  `interactions_y${start.getUTCFullYear()}m${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
/** @param {Date} start @param {number} n */
const addMonths = (start, n) =>
  new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + n, 1));

/**
 * The interaction log's database side (ADR 0054): monthly partitions made and dropped through
 * two guarded functions, held rows copied out before a drop, impressions trimmed at 60 days.
 */
describe('interaction log maintenance (Phase 16)', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  /** The module's own connection style: camel-cased columns, like the kernel's. */
  /** @type {import('postgres').Sql} */
  let camel;
  const data = buildSeedData();
  const [held, other, third] = data.users.map((u) => /** @type {any} */ (u));
  const now = new Date();
  /** @type {{ name: string, value: number }[]} */
  const gauges = [];

  const role = 'vouch_discovery';
  /** A unit of work as the module's role, committed (maintenance needs several). */
  const uow = {
    run: (/** @type {any} */ fn) =>
      camel.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL ROLE ${role}`);
        return fn({ tx, stores: createDiscoveryStores(tx), emit: async () => 1 });
      }),
  };
  const interactions = () =>
    makeInteractions(
      /** @type {any} */ ({
        useCase: (/** @type {string} */ _name, /** @type {any} */ fn) => fn,
        uow,
        decks: {},
        identity: {},
        flags: { isEnabledOr: async () => true },
        rateLimiter: { hit: async () => {} },
        metrics: {
          count: () => {},
          setGauge: (
            /** @type {string} */ name,
            /** @type {string} */ _h,
            /** @type {any} */ _l,
            /** @type {number} */ value,
          ) => gauges.push({ name, value }),
        },
        tracking: {
          enabledByDefault: true,
          retentionDays: 180,
          impressionRetentionDays: 60,
          partitionsAhead: 2,
          batchMax: 20,
          perMinute: 60,
        },
        read: (/** @type {any} */ fn) => uow.run((/** @type {any} */ { stores }) => fn(stores)),
        marks: {},
        clock: { now: () => now },
        logger: { info: () => {} },
      }),
    );

  beforeAll(async () => {
    db = await startDatabase();
    camel = postgres(db.url, { max: 2, transform: postgres.camel, onnotice: () => {} });
    await db.sql`INSERT INTO platform.campus_clusters ${db.sql(/** @type {any} */ (data.cluster))}`;
    await db.sql`INSERT INTO platform.colleges ${db.sql(/** @type {any} */ (data.colleges))}`;
    await db.sql`INSERT INTO identity.users ${db.sql(/** @type {any} */ ([held, other, third]))}`;
  }, DB_HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await camel?.end({ timeout: 5 });
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('the migration made last month, this month and two ahead; making them again does nothing', async () => {
    const thisMonth = monthOf(now);
    const want = [-1, 0, 1, 2].map((n) => nameOf(addMonths(thisMonth, n))).sort();
    const have = (
      await db.sql`SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
        JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = 'interactions'`
    )
      .map((r) => r.name)
      .sort();
    expect(have).toEqual(want);
    const again = await asRole(
      db.sql,
      role,
      (tx) => tx`SELECT discovery.ensure_partitions(2) AS n`,
    );
    expect(again[0]?.n).toBe(0);
  });

  it('the module role can only use the two functions: no direct partition work, no bad names', async () => {
    await expect(
      asRole(
        db.sql,
        role,
        (tx) =>
          tx`CREATE TABLE discovery.interactions_y2020m01 PARTITION OF discovery.interactions
            FOR VALUES FROM ('2020-01-01') TO ('2020-02-01')`,
      ),
    ).rejects.toThrow();
    await expect(
      asRole(db.sql, role, (tx) => tx`SELECT discovery.ensure_partitions(99)`),
    ).rejects.toThrow(/out of range/);
    await expect(
      asRole(db.sql, role, (tx) => tx`SELECT discovery.drop_partition('identity_users', now())`),
    ).rejects.toThrow(/not an interactions partition/);
    // The current month is never dropped, whatever the caller says.
    const current = nameOf(monthOf(now));
    const dropped = await asRole(
      db.sql,
      role,
      (tx) => tx`SELECT discovery.drop_partition(${current}, now() + interval '5 years') AS d`,
    );
    expect(dropped[0]?.d).toBe(false);
    // Other roles cannot call the functions at all.
    await expect(
      asRole(db.sql, 'vouch_matching', (tx) => tx`SELECT discovery.ensure_partitions(1)`),
    ).rejects.toThrow();
  });

  it(
    'retention: old months are dropped (held rows copied out first), impressions go at 60 days, a released hold expires',
    async () => {
      const thisMonth = monthOf(now);
      const old = addMonths(thisMonth, -8);
      const mid = addMonths(thisMonth, -3);
      // The month that holds the 180-day cutoff: part of it is inside retention, so it stays.
      const straddle = monthOf(new Date(now.getTime() - 180 * DAY));
      for (const start of [old, mid, straddle]) {
        await db.sql.unsafe(
          `CREATE TABLE discovery.${nameOf(start)} PARTITION OF discovery.interactions
         FOR VALUES FROM ('${start.toISOString()}') TO ('${addMonths(start, 1).toISOString()}')`,
        );
      }
      const at = (/** @type {Date} */ start) => new Date(start.getTime() + 5 * DAY);
      /** @param {any} u @param {any} t @param {number} kind @param {Date} when */
      const put = (u, t, kind, when) =>
        db.sql`INSERT INTO discovery.interactions (user_id, target_id, kind, created_at)
        VALUES (${u.id}, ${t.id}, ${kind}, ${when})`;
      // In the month that is about to go: one row of the held person, one about them, one other.
      await put(held, other, 4, at(old));
      await put(other, held, 4, at(old));
      await put(other, third, 4, at(old));
      // In the middle month (inside 180 days, older than 60): impressions and a like.
      await put(held, other, 1, at(mid));
      await put(other, third, 1, at(mid));
      await put(other, third, 4, at(mid));
      await put(other, third, 4, new Date(straddle.getTime() + DAY));
      // Recent: an impression inside 60 days stays.
      await put(other, third, 1, new Date(now.getTime() - 10 * DAY));
      await db.sql`INSERT INTO identity.legal_holds (id, user_id, reason, placed_by)
      VALUES (${'01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e51'}, ${held.id}, 'lawful request', ${other.id})`;

      const first = await interactions().maintenance();
      expect(first.dropped).toBe(1);
      expect(first.copied).toBe(2);
      expect(first.impressionsDeleted).toBe(1);

      const names = (
        await db.sql`SELECT relname FROM pg_class WHERE relname LIKE 'interactions_y%'`
      ).map((r) => r.relname);
      expect(names).not.toContain(nameOf(old));
      expect(names).toContain(nameOf(mid));
      expect(names).toContain(nameOf(straddle));
      // Held person's rows (as actor and as target) survived the drop; the stranger's did not.
      const heldRows = await db.sql`SELECT user_id, target_id FROM discovery.interactions_held`;
      expect(heldRows).toHaveLength(2);
      expect(heldRows.every((r) => r.user_id === held.id || r.target_id === held.id)).toBe(true);
      // Impressions: the held person's kept, the other's old one deleted, the like kept, recent kept.
      const rest =
        await db.sql`SELECT user_id, kind FROM discovery.interactions ORDER BY kind, user_id`;
      expect(rest.map((r) => r.kind).sort()).toEqual([1, 1, 4, 4]);
      expect(rest.filter((r) => r.kind === 1).some((r) => r.user_id === held.id)).toBe(true);
      // Gauges for the dashboard.
      expect(gauges.some((g) => g.name === 'vouch_interactions_partition_bytes')).toBe(true);

      // The hold ends: the next run lets the held copies go (they are past retention).
      await db.sql`UPDATE identity.legal_holds SET released_at = now(), released_by = ${other.id}`;
      const second = await interactions().maintenance();
      expect(second.released).toBe(2);
      expect(await db.sql`SELECT 1 FROM discovery.interactions_held`).toHaveLength(0);
      // Now the held person's old impression goes too.
      expect(second.impressionsDeleted).toBe(1);
    },
    DB_HOOK_TIMEOUT_MS,
  );

  it('a partition is never dropped inside retention, even if asked to', async () => {
    const recent = addMonths(monthOf(now), -1);
    const name = nameOf(recent);
    const res = await asRole(
      db.sql,
      role,
      (tx) => tx`SELECT discovery.drop_partition(${name}, now() + interval '5 years') AS d`,
    );
    expect(res[0]?.d).toBe(false);
  });
});
