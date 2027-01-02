// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { at, radarHelpers } from './helpers.js';

/**
 * Radar reports and the admin restriction endpoints (Phase 18, Stage 4, ADRs 0069 and 0071).
 */
describe('radar reports and restrictions (Phase 18, Stage 4)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let mod;
  /** @type {string} */
  let admin;

  beforeAll(async () => {
    b = await startBackend({
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_NEARBY_PER_MINUTE: '600',
      RADAR_MAX_SPEED_MPS: '200',
      // Test accounts are new: let them count as reporters.
      REPORTER_MIN_ACCOUNT_DAYS: '0',
      // Accounts made together in a test would look like brigading (which never restricts).
      REPORT_BURST_LINKED: '50',
      RADAR_AUTORESTRICT_REPORTS: '3',
    });
    r = radarHelpers(b);
    mod = await (await b.createStaff('moderator')).login();
    admin = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {{ token: string }} reporter @param {{ publicId: string }} target */
  const report = (reporter, target) =>
    b.call('POST', '/v1/reports', {
      token: reporter.token,
      body: { targetId: target.publicId, context: 'radar', reason: 'harassment' },
    });
  /** @param {string} userId */
  const restrictionsOf = (userId) =>
    b.infra.admin`SELECT id, source, trigger, review FROM safety.feature_restrictions
      WHERE user_id = ${userId} AND lifted_at IS NULL`;

  /** @param {number} [wrongful]  Wrongful reports on the reporter's record. */
  async function reporter(wrongful = 0) {
    const user = await r.radarUser();
    if (wrongful > 0) {
      await b.infra
        .admin`INSERT INTO safety.reporter_standing (user_id, wrongful_reports, updated_at)
        VALUES (${user.id}, ${wrongful}, now())`;
    }
    return user;
  }

  it('a report from a Radar card is filed with no position in it', async () => {
    const spot = 50;
    const target = await r.radarUser();
    const person = await r.radarUser();
    await r.onRadar(target, at(spot, 2));
    await r.onRadar(person, at(spot, 0));
    const res = await report(person, target);
    expect(res.status).toBe(201);
    const [row] = await b.infra
      .admin`SELECT context, evidence::text AS evidence FROM safety.reports WHERE id = ${res.body.reportId}`;
    expect(row?.context).toBe('radar');
    // Keys and band values only: a bare substring search also matched random photo keys
    // (a key containing "lnG" once failed this test).
    expect(row?.evidence).not.toMatch(
      /"\w*(lat|lng|lon|geohash|cell|band|angle|distance)\w*"\s*:|"(nearby|very_close|around)"/i,
    );
  }, 120_000);

  it('three reporters in good standing restrict Radar and queue the restriction for review; the profile stays', async () => {
    const spot = 51;
    const target = await r.radarUser();
    await r.onRadar(target, at(spot, 2));
    const people = [await reporter(), await reporter(), await reporter()];
    await report(people[0] ?? target, target);
    await report(people[1] ?? target, target);
    expect(await restrictionsOf(target.id)).toHaveLength(0);
    await report(people[2] ?? target, target);
    const rows = await restrictionsOf(target.id);
    expect(rows).toEqual([
      expect.objectContaining({ source: 'auto', trigger: 'reports', review: 'pending' }),
    ]);
    // It is in the admin review queue, with the reports behind it.
    const queue = await b.call('GET', '/v1/admin/restrictions?review=pending', { token: mod });
    expect(queue.status).toBe(200);
    expect(JSON.stringify(queue.body)).toContain(target.publicId);
    const detail = await b.call('GET', `/v1/admin/restrictions/${rows[0]?.id}`, { token: mod });
    expect(detail.status).toBe(200);
    expect(detail.body.reports).toHaveLength(3);
    // Radar is off for them, with the generic answer only; their profile is untouched.
    const refused = await r.start(target);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('FEATURE_RESTRICTED');
    expect(JSON.stringify(refused.body)).not.toMatch(/report|reporter|three|seven/i);
    expect(await b.infra.admin`SELECT status FROM identity.users WHERE id = ${target.id}`).toEqual([
      { status: 'active' },
    ]);
    expect(
      await b.infra.admin`SELECT status FROM profiles.profiles WHERE user_id = ${target.id}`,
    ).toEqual([{ status: 'active' }]);
  }, 240_000);

  it('reporters with a record of wrongful reports count for less (or nothing)', async () => {
    const spot = 52;
    const target = await r.radarUser();
    await r.onRadar(target, at(spot, 2));
    // Three people whose reports were found wrongful twice: weight 0 each.
    for (const p of [await reporter(2), await reporter(2), await reporter(2)])
      await report(p, target);
    expect(await restrictionsOf(target.id)).toHaveLength(0);
    // 1 + 1 + 0.5 = 2.5: still short of 3.
    for (const p of [await reporter(), await reporter(), await reporter(1)])
      await report(p, target);
    expect(await restrictionsOf(target.id)).toHaveLength(0);
    // 2.5 + 0.5 = 3: reached.
    await report(await reporter(1), target);
    expect(await restrictionsOf(target.id)).toHaveLength(1);
  }, 240_000);

  it('one person reporting again does not count twice', async () => {
    const target = await r.radarUser();
    const person = await reporter();
    for (let i = 0; i < 3; i += 1) await report(person, target);
    expect(await restrictionsOf(target.id)).toHaveLength(0);
  }, 120_000);

  describe('the five restriction endpoints by role', () => {
    /** @param {string} [token] @param {string} [path] @param {string} [method] @param {unknown} [body] */
    const hit = (token, path, method, body) =>
      b.call(/** @type {string} */ (method), /** @type {string} */ (path), {
        ...(token ? { token } : {}),
        ...(body === undefined ? {} : { body }),
      });

    it('a moderator can list, view, review and lift but not create; an admin can do all five; no token or a user token does none', async () => {
      const subject = await r.radarUser();
      const user = await r.radarUser();
      const ids = /** @type {string[]} */ ([]);
      // Create: admin only.
      const asMod = await hit(mod, '/v1/admin/restrictions', 'POST', {
        userId: subject.publicId,
        feature: 'radar',
        reason: 'because',
      });
      expect(asMod.status).toBe(403);
      expect((await restrictionsOf(subject.id)).length).toBe(0);
      for (const token of [undefined, user.token]) {
        const denied = await hit(token, '/v1/admin/restrictions', 'POST', {
          userId: subject.publicId,
          feature: 'radar',
          reason: 'because',
        });
        expect([401, 403]).toContain(denied.status);
      }
      const created = await hit(admin, '/v1/admin/restrictions', 'POST', {
        userId: subject.publicId,
        feature: 'radar',
        reason: 'because',
      });
      expect(created.status).toBe(201);
      ids.push(created.body.restrictionId);
      const id = ids[0] ?? '';

      // List and view: both roles; nobody else.
      for (const token of [mod, admin]) {
        const list = await hit(token, '/v1/admin/restrictions', 'GET');
        expect(list.status).toBe(200);
        expect(JSON.stringify(list.body)).toContain(subject.publicId);
        expect((await hit(token, `/v1/admin/restrictions/${id}`, 'GET')).status).toBe(200);
      }
      for (const token of [undefined, user.token]) {
        expect([401, 403]).toContain((await hit(token, '/v1/admin/restrictions', 'GET')).status);
        expect([401, 403]).toContain(
          (await hit(token, `/v1/admin/restrictions/${id}`, 'GET')).status,
        );
        expect([401, 403]).toContain(
          (await hit(token, `/v1/admin/restrictions/${id}/lift`, 'POST', {})).status,
        );
        expect([401, 403]).toContain(
          (await hit(token, `/v1/admin/restrictions/${id}/review`, 'POST', { decision: 'keep' }))
            .status,
        );
      }
      // Review ("keep") applies to automatic restrictions: make one with three reports.
      const target = await r.radarUser();
      for (const p of [await reporter(), await reporter(), await reporter()])
        await report(p, target);
      const [auto] = await restrictionsOf(target.id);
      for (const token of [mod, admin]) {
        // A moderator keeps it; the admin's repeat is idempotent.
        const kept = await hit(token, `/v1/admin/restrictions/${auto?.id}/review`, 'POST', {
          decision: 'keep',
        });
        expect(kept.status).toBe(200);
        expect(kept.body.review).toBe('kept');
      }
      // Lift: both roles.
      const liftedByMod = await hit(mod, `/v1/admin/restrictions/${auto?.id}/lift`, 'POST', {});
      expect(liftedByMod.status).toBe(200);
      expect(liftedByMod.body.liftedAt).not.toBeNull();
      const liftedByAdmin = await hit(admin, `/v1/admin/restrictions/${id}/lift`, 'POST', {});
      expect(liftedByAdmin.status).toBe(200);
      // Unknown ids are 404 for both roles.
      for (const token of [mod, admin]) {
        expect(
          (await hit(token, '/v1/admin/restrictions/00000000-0000-7000-8000-00000000dead', 'GET'))
            .status,
        ).toBe(404);
      }
    }, 240_000);
  });
});
