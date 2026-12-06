// @ts-check
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSeedData } from '../../scripts/seed.js';
import { createSafetyStores } from '../../src/modules/safety/adapters/pg/stores.js';
import { makeRestrictions } from '../../src/modules/safety/application/restrictions.js';
import { SYSTEM_ACTOR_ID } from '../../src/modules/safety/domain/reports.js';
import { asRole, DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

const HOUR = 3_600_000;

/** Feature restrictions (Phase 18, ADR 0069): the safety tables, the published view and the use cases. */
describe('feature restrictions (Phase 18)', () => {
  /** @type {import('./helpers.js').TestDatabase} */
  let db;
  /** @type {import('postgres').Sql} */
  let camel;
  const data = buildSeedData();
  const [alice, bob, carol, dave] = data.users.map((u) => /** @type {any} */ (u));
  let now = new Date();
  /** @type {{ name: string, payload: any }[]} */
  const events = [];
  let ids = 0;
  const newId = () => `00000000-0000-7000-8000-${String(++ids).padStart(12, '0')}`;

  const uow = {
    run: (/** @type {any} */ fn) =>
      camel.begin(async (tx) => {
        await tx.unsafe('SET LOCAL ROLE vouch_safety');
        return fn({
          tx,
          stores: createSafetyStores(tx),
          emit: async (/** @type {any} */ event, /** @type {any} */ payload) => {
            events.push({ name: event.name, payload });
            return 1;
          },
        });
      }),
  };
  const restrictions = () =>
    makeRestrictions(
      /** @type {any} */ ({
        uow,
        read: (/** @type {any} */ fn) => uow.run((/** @type {any} */ { stores }) => fn(stores)),
        identity: {
          getUsersByIds: async (/** @type {string[]} */ list) =>
            [alice, bob, carol, dave]
              .filter((u) => list.includes(u.id))
              .map((u) => ({ id: u.id, publicId: u.public_id })),
        },
        clock: { now: () => now },
        newId,
      }),
    );
  /** @param {any} user */
  const make = (user, extra = {}) =>
    restrictions().create({
      userId: user.id,
      feature: 'radar',
      reason: 'test',
      source: 'admin',
      trigger: 'admin',
      actorId: alice.id,
      ...extra,
    });
  const names = () => events.map((e) => e.name);

  beforeAll(async () => {
    db = await startDatabase();
    camel = postgres(db.url, { max: 2, transform: postgres.camel, onnotice: () => {} });
    await db.sql`INSERT INTO platform.campus_clusters ${db.sql(/** @type {any} */ (data.cluster))}`;
    await db.sql`INSERT INTO platform.colleges ${db.sql(/** @type {any} */ (data.colleges))}`;
    await db.sql`INSERT INTO identity.users ${db.sql(/** @type {any} */ ([alice, bob, carol, dave]))}`;
  }, DB_HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await camel?.end({ timeout: 5 });
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  it('a staff restriction is stored, emitted once, shown to the radar check, and conflicts with a second', async () => {
    const r = await make(bob, { trail: null });
    expect(r).toMatchObject({
      userId: bob.public_id,
      feature: 'radar',
      source: 'admin',
      review: 'not_needed',
      liftedAt: null,
    });
    expect(names()).toEqual(['feature.restricted.v1']);
    expect(await restrictions().restrictedAmong([bob.id, carol.id], 'radar')).toEqual([bob.id]);
    await expect(make(bob)).rejects.toMatchObject({ code: 'CONFLICT' });
    // The published view shows it to the read role, and nothing can write through it.
    const seen = await asRole(
      db.sql,
      'vouch_views',
      (tx) => tx`SELECT user_id FROM safety.active_feature_restrictions_v`,
    );
    expect(seen.map((x) => x.user_id)).toEqual([bob.id]);
    await expect(
      asRole(db.sql, 'vouch_safety', (tx) => tx`DELETE FROM safety.active_feature_restrictions_v`),
    ).rejects.toThrow();
  });

  it('lifting is idempotent, emits once and frees the user', async () => {
    const [row] = await restrictions()
      .list({ active: true, review: 'any', limit: 10 })
      .then((p) => p.items);
    const before = events.length;
    const lifted = await restrictions().lift(/** @type {any} */ (row).restrictionId, alice.id);
    expect(lifted.liftedAt).not.toBeNull();
    await restrictions().lift(/** @type {any} */ (row).restrictionId, alice.id);
    expect(events.slice(before).map((e) => e.name)).toEqual(['feature.restriction_lifted.v1']);
    expect(await restrictions().restrictedAmong([bob.id], 'radar')).toEqual([]);
    await expect(make(bob)).resolves.toBeTruthy();
  });

  it('a restriction with an end stops applying then, and a new one replaces the stale open row', async () => {
    const end = new Date(now.getTime() + HOUR).toISOString();
    await make(carol, { expiresAt: end });
    expect(await restrictions().restrictedAmong([carol.id], 'radar')).toEqual([carol.id]);
    now = new Date(now.getTime() + 2 * HOUR);
    expect(await restrictions().restrictedAmong([carol.id], 'radar')).toEqual([]);
    const before = events.length;
    await make(carol);
    expect(events.slice(before).map((e) => e.name)).toEqual([
      'feature.restriction_lifted.v1',
      'feature.restricted.v1',
    ]);
    await expect(
      make(dave, { expiresAt: new Date(now.getTime() - 1000).toISOString() }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('an automatic restriction waits in the review queue with its reports; keeping and lifting close it', async () => {
    // Two reports behind the restriction.
    const reportIds = [newId(), newId()];
    for (const id of reportIds) {
      await uow.run((/** @type {any} */ { stores }) =>
        stores.reports.insert({
          id,
          reporterId: alice.id,
          targetId: dave.id,
          context: 'profile',
          reason: 'inappropriate_content',
          evidence: {},
          createdAt: now,
        }),
      );
    }
    const auto = await restrictions().autoRestrict({
      userId: dave.id,
      feature: 'radar',
      reason: 'Reported by 3 people in 7 days.',
      trigger: 'reports',
      reports: reportIds.map((reportId, i) => ({ reportId, weight: i === 0 ? 1 : 0.5 })),
    });
    expect(auto).toMatchObject({ source: 'auto', trigger: 'reports', review: 'pending' });
    // A second automatic call changes nothing.
    expect(
      await restrictions().autoRestrict({
        userId: dave.id,
        feature: 'radar',
        reason: 'again',
        trigger: 'reports',
      }),
    ).toBeNull();
    const queue = await restrictions().list({ active: true, review: 'pending', limit: 10 });
    expect(queue.items.map((/** @type {any} */ i) => i.userId)).toEqual([dave.public_id]);
    const detail = await restrictions().get(/** @type {any} */ (auto).restrictionId);
    expect(detail.reports.map((/** @type {any} */ r) => r.weight).sort()).toEqual([0.5, 1]);
    const kept = await restrictions().keep(detail.restrictionId, alice.id);
    expect(kept).toMatchObject({ review: 'kept' });
    expect(
      (await restrictions().list({ active: true, review: 'pending', limit: 10 })).items,
    ).toEqual([]);
    const lifted = await restrictions().lift(detail.restrictionId, alice.id);
    expect(lifted.liftedAt).not.toBeNull();
    // Keeping a restriction that is not waiting for review is refused.
    const staff = await make(dave);
    await expect(restrictions().keep(staff.restrictionId, alice.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await restrictions().lift(staff.restrictionId, alice.id);
  });

  it('lifting a pending automatic restriction closes its review as lifted', async () => {
    const auto = /** @type {any} */ (
      await restrictions().autoRestrict({
        userId: alice.id,
        feature: 'radar',
        reason: 'anomalies',
        trigger: 'anomaly',
        anomalyCount: 3,
      })
    );
    expect((await restrictions().get(auto.restrictionId)).anomalyCount).toBe(3);
    const lifted = await restrictions().lift(auto.restrictionId, bob.id);
    expect(lifted.review).toBe('lifted');
    expect(lifted.reviewedAt).not.toBeNull();
  });

  it('the nightly expiry lifts finished restrictions as the system and emits once', async () => {
    const r = await make(dave, { expiresAt: new Date(now.getTime() + HOUR).toISOString() });
    now = new Date(now.getTime() + 2 * HOUR);
    const before = events.length;
    expect(await restrictions().liftExpired()).toBeGreaterThanOrEqual(1);
    expect(events.slice(before).map((e) => e.name)).toContain('feature.restriction_lifted.v1');
    const row =
      await db.sql`SELECT lifted_by FROM safety.feature_restrictions WHERE id = ${r.restrictionId}`;
    expect(row[0]?.lifted_by).toBe(SYSTEM_ACTOR_ID);
  });

  it('erasing a user deletes their restrictions', async () => {
    await make(carol).catch(() => {});
    await uow.run((/** @type {any} */ { stores }) => stores.erasure.eraseUser(carol.id));
    const left =
      await db.sql`SELECT 1 FROM safety.feature_restrictions WHERE user_id = ${carol.id}`;
    expect(left).toHaveLength(0);
  });
});
