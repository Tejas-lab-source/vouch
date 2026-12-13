// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { EVENTS_ENV, eventsHelpers } from '../events/helpers.js';
import { GOSSIP_ENV, gossipHelpers } from '../gossip/helpers.js';
import { COLLEGE_ID, startBackend } from '../phase10/harness.js';

/**
 * Phase 26, stage B: the College Hub's Gossip and Events tabs. New posts and events carry the
 * author's campus; `campus=mine` / `myCampusOnly` keep my campus plus rows with no campus (older
 * ones, single-campus colleges). Without the filter nothing changes. The campus is never sent.
 */
describe('College Hub campus filters (Phase 26B)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof gossipHelpers>} */
  let g;
  /** @type {ReturnType<typeof eventsHelpers>} */
  let e;
  /** @type {string} */
  let mainCampus;
  /** @type {string} */
  let northCampus;

  beforeAll(async () => {
    b = await startBackend({ ...GOSSIP_ENV, ...EVENTS_ENV, COLLEGE_HUB_ENABLED: 'true' });
    g = gossipHelpers(b);
    e = eventsHelpers(b);
    const [main] = await b.infra.admin`SELECT id FROM platform.campuses
      WHERE college_id = ${COLLEGE_ID} AND slug = 'main'`;
    mainCampus = main.id;
    northCampus = String(b.app.platform.newId());
    await b.infra.admin`INSERT INTO platform.campuses (id, college_id, name, slug)
      VALUES (${northCampus}, ${COLLEGE_ID}, 'North campus', 'north')`;
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  /** @param {{ id: string }} user @param {string | null} campusId */
  const placeAt = (user, campusId) =>
    b.infra.admin`UPDATE identity.users SET campus_id = ${campusId} WHERE id = ${user.id}`;

  it('gossip: new posts carry the campus; campus=mine shows my campus and campus-less posts', async () => {
    const atMain = await g.gossipUser();
    const atNorth = await g.gossipUser();
    const reader = await g.gossipUser();
    await placeAt(atMain, mainCampus);
    await placeAt(atNorth, northCampus);
    await placeAt(reader, mainCampus);
    const a = await g.postAndSettle(atMain, 'the canteen samosas are back on the menu today');
    const n = await g.postAndSettle(atNorth, 'north block library is open late this week');
    const old = await g.postAndSettle(atMain, 'an older post from before campuses existed here');
    expect(a.row.campus_id).toBe(mainCampus);
    expect(n.row.campus_id).toBe(northCampus);
    await b.infra.admin`UPDATE gossip.posts SET campus_id = NULL WHERE id = ${old.id}`;

    const mine = await b.call('GET', '/v1/gossip?limit=50&campus=mine', { token: reader.token });
    expect(mine.status).toBe(200);
    const mineIds = mine.body.items.map((/** @type {any} */ p) => p.id);
    expect(mineIds).toEqual(expect.arrayContaining([a.id, old.id]));
    expect(mineIds).not.toContain(n.id);
    expect(JSON.stringify(mine.body)).not.toMatch(/campusId|campus_id/);
    expect(JSON.stringify(mine.body)).not.toContain(mainCampus);

    const all = (await g.readerSees(reader)).map((p) => p.id);
    expect(all).toEqual(expect.arrayContaining([a.id, n.id, old.id]));

    // No campus yet: the filter keeps everything (the Hub shows the picker instead).
    await placeAt(reader, null);
    const none = await b.call('GET', '/v1/gossip?limit=50&campus=mine', { token: reader.token });
    expect(none.body.items.map((/** @type {any} */ p) => p.id)).toEqual(
      expect.arrayContaining([a.id, n.id]),
    );
    const bad = await b.call('GET', '/v1/gossip?campus=north', { token: reader.token });
    expect(bad.status).toBe(400);
  });

  it('events: new events carry the campus; myCampusOnly shows my campus and campus-less events at my college', async () => {
    const mainHost = await e.host({ name: 'Meera' });
    const northHost = await e.host({ name: 'Nikhil' });
    const reader = await e.person({ name: 'Riya' });
    await placeAt(mainHost, mainCampus);
    await placeAt(northHost, northCampus);
    await placeAt(reader, mainCampus);
    const atMain = await e.liveEvent(mainHost, { title: 'Main lawn chai' });
    const atNorth = await e.liveEvent(northHost, { title: 'North block chai' });
    const wide = await e.liveEvent(mainHost, { title: 'College wide chai' });
    await b.infra.admin`UPDATE events.events SET campus_id = NULL WHERE id = ${wide}`;
    const [row] = await b.infra.admin`SELECT campus_id FROM events.events WHERE id = ${atMain}`;
    expect(row.campus_id).toBe(mainCampus);

    const mine = await b.call('GET', '/v1/events?myCampusOnly=true', { token: reader.token });
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    const ids = mine.body.items.map((/** @type {any} */ x) => x.eventId);
    expect(ids).toEqual(expect.arrayContaining([atMain, wide]));
    expect(ids).not.toContain(atNorth);
    expect(JSON.stringify(mine.body)).not.toMatch(/campusId|campus_id/);
    expect(JSON.stringify(mine.body)).not.toContain(mainCampus);

    const all = await b.call('GET', '/v1/events', { token: reader.token });
    expect(all.body.items.map((/** @type {any} */ x) => x.eventId)).toEqual(
      expect.arrayContaining([atMain, atNorth, wide]),
    );
  });
});
