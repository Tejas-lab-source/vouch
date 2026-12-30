// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCell } from '../../../src/modules/radar/domain/cell.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { CLUSTER, startBackend } from '../phase10/harness.js';
import { at, radarHelpers, RADAR_TEST_SECRETS } from './helpers.js';

/**
 * Phase 29, Stage C (ADRs 0134, 0135): Start Searching and the campus activity map.
 *
 * Search: only while Radar is on and the person is visible (no invisible browsing), the same
 * eligibility as nearby (blocks, restrictions, private places, the crowd rule), never a coordinate
 * or a distance in any answer. The map: staff-named areas with a coarse level only, nothing below
 * the minimum, one cached answer per campus, restricted people not counted; staff area management
 * is admin-only and audited.
 */
describe('radar search and campus map (Phase 29, Stage C)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string} */
  let admin;
  /** @type {string} */
  let mod;

  beforeAll(async () => {
    b = await startBackend({
      ...RADAR_TEST_SECRETS,
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_OFFSET_M: '0',
      RADAR_NEARBY_PER_MINUTE: '100',
      RADAR_MAP_MIN_PEOPLE: '5',
      RADAR_MAP_REFRESH_SECONDS: '300',
    });
    r = radarHelpers(b);
    admin = await (await b.createStaff('admin')).login();
    mod = await (await b.createStaff('moderator')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {{ token: string }} user */
  const search = (user) => b.call('POST', '/v1/radar/search', { token: user.token, body: {} });
  /** @param {{ token: string }} user */
  const map = (user) => b.call('GET', '/v1/radar/map', { token: user.token });
  /** @param {any} body */
  const idsOf = (body) => body.cards.map((/** @type {any} */ c) => c.card.userId);
  /** Every key that could carry a position, a distance or a count. */
  const LEAK =
    /"(lat|lng|latitude|longitude|accuracyM|distance\w*|metres|meters|cell|cells?Count|count|total|people)"/i;
  const clearMap = () => r.redis.del(`radar:map:${CLUSTER}`);
  /** @param {string} cell @param {string} name */
  const putArea = (cell, name, token = admin, id = b.app.platform.newId()) =>
    b.call('PUT', `/v1/admin/radar/areas/${id}`, {
      token,
      body: { clusterId: CLUSTER, name, cells: [cell] },
    });

  it('search needs Radar on and a visibility that shows the person (no invisible browsing)', async () => {
    const off = await r.radarUser();
    expect((await search(off)).body.error.code).toBe('RADAR_NOT_ACTIVE');
    const nobody = await r.radarUser({ visibility: 'nobody' });
    await r.start(nobody);
    expect((await search(nobody)).body.error.code).toBe('RADAR_NOT_ACTIVE');
    // On, but no position yet: waiting, never an error and never anyone.
    const fresh = await r.radarUser();
    expect((await r.start(fresh)).status).toBe(200);
    expect((await search(fresh)).body).toEqual({ state: 'waiting', cards: [] });
    // Off again: refused before anything is computed.
    await b.call('DELETE', '/v1/radar/presence', { token: fresh.token });
    expect((await search(fresh)).body.error.code).toBe('RADAR_NOT_ACTIVE');
  }, 120_000);

  it('search shows eligible people with a band only; blocked and restricted people are left out; no coordinate anywhere', async () => {
    const spot = 40;
    const viewer = await r.radarUser();
    await r.onRadar(viewer, at(spot, 0));
    const shown = [];
    for (const offset of [0, 0, 0]) {
      const u = await r.radarUser();
      await r.onRadar(u, at(spot, offset));
      shown.push(u);
    }
    const blocked = await r.radarUser();
    await r.onRadar(blocked, at(spot, 0));
    const restricted = await r.radarUser();
    await r.onRadar(restricted, at(spot, 0));
    await b.call('POST', '/v1/blocks', {
      token: viewer.token,
      body: { targetId: blocked.publicId },
    });
    await b.call('POST', '/v1/admin/restrictions', {
      token: admin,
      body: { userId: restricted.publicId, feature: 'radar', reason: 'test' },
    });
    const res = await search(viewer);
    expect(res.status).toBe(200);
    expect(res.body.state).toBe('visible');
    const ids = idsOf(res.body);
    for (const u of shown) expect(ids).toContain(u.publicId);
    expect(ids).not.toContain(blocked.publicId);
    expect(ids).not.toContain(restricted.publicId);
    expect(ids).not.toContain(viewer.publicId);
    for (const c of res.body.cards) {
      expect(['very_close', 'nearby', 'around']).toContain(c.band);
    }
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(LEAK);
    // The exact positions sent are nowhere in the answer.
    expect(text).not.toContain(String(at(spot, 0).lat).slice(0, 7));
    // The restricted person cannot search.
    expect((await search(restricted)).body.error.code).toBe('FEATURE_RESTRICTED');
  }, 180_000);

  it('a searcher in a private place is hidden and sees nobody; the crowd rule still applies', async () => {
    const spot = 41;
    const viewer = await r.radarUser();
    await r.onRadar(viewer, at(spot, 0));
    // One other person in the same cell: alone, shown in the widest band (no "just one" signal).
    const lone = await r.radarUser();
    await r.onRadar(lone, at(spot, 0));
    const before = await search(viewer);
    const card = before.body.cards.find((/** @type {any} */ c) => c.card.userId === lone.publicId);
    expect(card?.band).toBe('around');
    await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
      token: viewer.token,
      body: at(spot, 0),
    });
    await r.ping(viewer, at(spot, 0));
    expect((await search(viewer)).body).toEqual({ state: 'hidden', cards: [] });
  }, 120_000);

  it('walking does not freeze anyone any more: every position places the person', async () => {
    const spot = 42;
    const walker = await r.radarUser();
    await r.start(walker);
    for (const cells of [0, 2, 4, 6, 8, 10, 12]) {
      expect((await r.ping(walker, at(spot, cells, 200))).body.state).toBe('visible');
      expect(JSON.parse((await r.sessionRaw(walker.id)) ?? 'null').cell).toBe(
        encodeCell(at(spot, cells).lat, at(spot, cells).lng),
      );
    }
    expect(await r.redis.exists(`radar:freeze:${walker.id}`)).toBe(0);
  }, 120_000);

  it('the map shows a coarse level only at 5 or more people, very busy at 15, and is cached for the refresh window', async () => {
    const spot = 43;
    const cell = encodeCell(at(spot, 0).lat, at(spot, 0).lng);
    const quietCell = encodeCell(at(spot, 30).lat, at(spot, 30).lng);
    const area = await putArea(cell.slice(0, 7), 'Central library');
    expect(area.status).toBe(200);
    const quiet = await putArea(quietCell, 'Back gate');
    expect(quiet.status).toBe(200);
    const viewer = await r.radarUser();
    /** @type {any[]} */
    const people = [];
    const add = async (/** @type {number} */ n) => {
      for (let i = 0; i < n; i += 1) {
        const u = await r.radarUser();
        await r.onRadar(u, at(spot, 0));
        people.push(u);
      }
    };
    /** @returns {Promise<any>} */
    const levelOf = async (/** @type {string} */ id) => {
      await clearMap();
      const res = await map(viewer);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toMatch(LEAK);
      return res.body.areas.find((/** @type {any} */ a) => a.id === id)?.activity;
    };
    await add(4);
    expect(await levelOf(area.body.id)).toBeNull();
    await add(1);
    expect(await levelOf(area.body.id)).toBe('busy');
    expect(await levelOf(quiet.body.id)).toBeNull();
    // A person restricted from Radar is not counted: back below the minimum.
    await b.call('POST', '/v1/admin/restrictions', {
      token: admin,
      body: { userId: people[0]?.publicId, feature: 'radar', reason: 'test' },
    });
    expect(await levelOf(area.body.id)).toBeNull();
    await add(11);
    expect(await levelOf(area.body.id)).toBe('very_busy');
    // Cached: the same answer for 5 minutes, whatever changes meanwhile, so refreshing tells
    // nobody when a single person arrives or leaves.
    const first = (await map(viewer)).body;
    for (const u of people.slice(1, 13)) {
      await b.call('DELETE', '/v1/radar/presence', { token: u.token });
    }
    const other = await r.radarUser();
    expect((await map(other)).body).toEqual(first);
    const ttl = await r.redis.pttl(`radar:map:${CLUSTER}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300_000);
    expect(await levelOf(area.body.id)).toBeNull();
  }, 300_000);

  it('the map does not need Radar on, but needs the consent and no restriction', async () => {
    const viewer = await r.radarUser();
    expect((await map(viewer)).status).toBe(200);
    const noConsent = await b.signUp();
    await b.completeProfile(noConsent);
    expect((await map(noConsent)).body.error.code).toBe('CONSENT_REQUIRED');
    const restricted = await r.radarUser();
    await b.call('POST', '/v1/admin/restrictions', {
      token: admin,
      body: { userId: restricted.publicId, feature: 'radar', reason: 'test' },
    });
    expect((await map(restricted)).body.error.code).toBe('FEATURE_RESTRICTED');
  }, 120_000);

  it('staff manage campus areas: admin only, audited, never moved to another campus', async () => {
    const id = b.app.platform.newId();
    // A moderator may not.
    expect((await putArea('tdr1y3b', 'Canteen', mod, id)).status).toBe(403);
    expect((await b.call('GET', '/v1/admin/radar/areas', { token: mod })).status).toBe(403);
    // Only geohash letters (no a, i, l, o; lower case) are accepted.
    expect((await putArea('tdr1y3a', 'Canteen', admin, id)).status).toBe(400);
    const created = await putArea('tdr1y3b', 'Canteen', admin, id);
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ id, clusterId: CLUSTER, name: 'Canteen' });
    const updated = await b.call('PUT', `/v1/admin/radar/areas/${id}`, {
      token: admin,
      body: { clusterId: CLUSTER, name: 'Main canteen', cells: ['tdr1y3b', 'tdr1y3b', 'tdr1y3c'] },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.cells).toEqual(['tdr1y3b', 'tdr1y3c']);
    const moved = await b.call('PUT', `/v1/admin/radar/areas/${id}`, {
      token: admin,
      body: { clusterId: b.app.platform.newId(), name: 'Main canteen', cells: ['tdr1y3b'] },
    });
    expect(moved.status).toBe(409);
    const list = await b.call('GET', `/v1/admin/radar/areas?clusterId=${CLUSTER}`, {
      token: admin,
    });
    expect(list.body.items.map((/** @type {any} */ a) => a.id)).toContain(id);
    expect((await b.call('DELETE', `/v1/admin/radar/areas/${id}`, { token: admin })).body).toEqual({
      removed: true,
    });
    expect((await b.call('DELETE', `/v1/admin/radar/areas/${id}`, { token: admin })).body).toEqual({
      removed: false,
    });
    // Audit entries are stored by the outbox consumer after each request returns (ADR 0025), so
    // wait until all three have landed before checking them.
    const audit = await eventually(async () => {
      const rows = await b.infra.admin`
        SELECT action FROM admin.audit_log WHERE target_type = 'radar_area' AND target_id = ${id}
        ORDER BY created_at`;
      return rows.length >= 3 ? rows : null;
    });
    expect(audit.map((/** @type {any} */ a) => a.action)).toEqual([
      'radar.area_created',
      'radar.area_updated',
      'radar.area_removed',
    ]);
  }, 120_000);
});
