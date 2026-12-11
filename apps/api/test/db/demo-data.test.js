// @ts-check
import postgres from 'postgres';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildDemoRows,
  DEMO_COUNTS,
  demoIds,
  demoPhoto,
  findViewer,
  insertDemoRows,
  removeDemoRows,
} from '../../scripts/demo-data.js';
import { seed } from '../../scripts/seed.js';
import { DB_HOOK_TIMEOUT_MS, startDatabase } from './helpers.js';

describe('demo data script', () => {
  /** @type {import('postgres').Sql} */
  let sql;
  /** @type {(() => Promise<void>) | undefined} */
  let stop;

  beforeAll(async () => {
    // DEMO_TEST_DATABASE_URL: an already migrated, empty database (when there is no Docker).
    if (process.env.DEMO_TEST_DATABASE_URL) {
      sql = postgres(process.env.DEMO_TEST_DATABASE_URL, { max: 2, onnotice: () => {} });
      stop = () => sql.end({ timeout: 5 });
    } else {
      const db = await startDatabase();
      sql = db.sql;
      stop = db.stop;
    }
    await seed(sql);
  }, DB_HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await stop?.();
  }, DB_HOOK_TIMEOUT_MS);

  it('derives the same ids on every call, and labels every person as a demo', async () => {
    expect(demoIds()).toEqual(demoIds());
    const viewer = /** @type {import("../../scripts/demo-data.js").Viewer} */ (
      await findViewer(sql, demoIds().all, undefined)
    );
    const rows = buildDemoRows(viewer, new Date());
    expect(rows.profiles).toHaveLength(DEMO_COUNTS.people);
    for (const profile of rows.profiles) expect(profile.bio).toMatch(/^Demo profile/);
  });

  it('draws photos at the requested size', async () => {
    const image = await demoPhoto('Aditi', ['#ff7a59', '#ffb36b'], 0, 400, 500);
    expect(await sharp(image).metadata()).toMatchObject({
      format: 'webp',
      width: 400,
      height: 500,
    });
  });

  it(
    'shows the viewer demo people, likes, chats, gossip, clubs and events, then removes them all',
    async () => {
      const viewer = /** @type {import("../../scripts/demo-data.js").Viewer} */ (
        await findViewer(sql, demoIds().all, undefined)
      );
      const rows = buildDemoRows(viewer, new Date());
      await insertDemoRows(sql, rows);
      await insertDemoRows(sql, rows); // idempotent
      const ids = demoIds();
      const people = ids.people.map((p) => p.userId);

      const [counts] = await sql`
        SELECT
          (SELECT count(*)::int FROM profiles.candidates_v c
            JOIN identity.active_users_v u ON u.id = c.user_id
            WHERE c.user_id = ANY(${people}::uuid[]) AND c.cluster_id = ${viewer.cluster_id}
              AND c.approved_photos >= 2
              AND c.gender = ANY(${viewer.interested_in}::smallint[])
              AND ${viewer.gender}::smallint = ANY(c.interested_in)) AS candidates,
          (SELECT count(*)::int FROM matching.like_backlog_v WHERE user_id = ${viewer.user_id}) AS backlog_rows,
          (SELECT pending FROM matching.like_backlog_v WHERE user_id = ${viewer.user_id}) AS pending,
          (SELECT count(*)::int FROM matching.active_matches_v
            WHERE ${viewer.user_id} IN (user_low, user_high)) AS matches,
          (SELECT count(*)::int FROM chat.messages WHERE conversation_id = ANY(${ids.matches.map((m) => m.conversationId)}::uuid[])) AS messages,
          (SELECT count(*)::int FROM gossip.posts WHERE college_id = ${viewer.college_id} AND status = 'live') AS gossip,
          (SELECT count(*)::int FROM clubs.posts WHERE college_id = ${viewer.college_id} AND status = 'published') AS club_posts,
          (SELECT count(*)::int FROM events.events WHERE college_id = ${viewer.college_id} AND status = 'live') AS events`;
      expect(counts).toEqual({
        candidates: DEMO_COUNTS.people,
        backlog_rows: 1,
        pending: DEMO_COUNTS.likesIn,
        matches: DEMO_COUNTS.matches,
        messages: DEMO_COUNTS.matches * 3,
        gossip: DEMO_COUNTS.gossip,
        club_posts: rows.clubPosts.length,
        events: DEMO_COUNTS.events,
      });

      // The viewer acts on a demo person through the app: those rows must go too.
      await sql`INSERT INTO matching.swipes (swiper_id, target_id, direction)
        VALUES (${viewer.user_id}, ${people[0]}, 0)`;
      await sql`INSERT INTO chat.messages (conversation_id, seq, sender_id, client_msg_id, body)
        VALUES (${ids.matches[0]?.conversationId}, 4, ${viewer.user_id}, gen_random_uuid(), 'hi')`;

      const { deleted } = await removeDemoRows(sql);
      expect(deleted).toBeGreaterThan(0);
      const [left] = await sql`
        SELECT
          (SELECT count(*)::int FROM identity.users WHERE id = ANY(${ids.all}::uuid[])) AS users,
          (SELECT count(*)::int FROM matching.swipes
            WHERE swiper_id = ANY(${people}::uuid[]) OR target_id = ANY(${people}::uuid[])) AS swipes,
          (SELECT count(*)::int FROM chat.messages WHERE sender_id = ${viewer.user_id}) AS messages,
          (SELECT count(*)::int FROM gossip.posts) AS gossip,
          (SELECT count(*)::int FROM clubs.clubs WHERE NOT official) AS clubs,
          (SELECT count(*)::int FROM events.events) AS events,
          (SELECT count(*)::int FROM profiles.profiles WHERE user_id = ${viewer.user_id}) AS viewer`;
      expect(left).toEqual({
        users: 0,
        swipes: 0,
        messages: 0,
        gossip: 0,
        clubs: 0,
        events: 0,
        viewer: 1,
      });
    },
    DB_HOOK_TIMEOUT_MS,
  );
});
