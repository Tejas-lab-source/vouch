// @ts-check
/* eslint-disable security/detect-object-injection -- the keys are the fixed surface names */
import { randomUUID } from 'node:crypto';
import { decideVisibility } from '@vouch/domain/visibility';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed } from '../../../scripts/seed.js';
import { createCandidateSource } from '../../../src/modules/discovery/adapters/pg/candidate-source.js';
import { makeEligibility } from '../../../src/modules/discovery/application/eligibility.js';
import { dealbreakers } from '../../../src/modules/discovery/application/filters/dealbreakers.js';
import { excludeBlocked } from '../../../src/modules/discovery/application/filters/exclude-blocked.js';
import { excludeInactive } from '../../../src/modules/discovery/application/filters/exclude-inactive.js';
import { excludeSelf } from '../../../src/modules/discovery/application/filters/exclude-self.js';
import { excludeSwiped } from '../../../src/modules/discovery/application/filters/exclude-swiped.js';
import { mutualPreferences } from '../../../src/modules/discovery/application/filters/mutual-preferences.js';
import { sameCollege } from '../../../src/modules/discovery/application/filters/same-college.js';
import { dealbreakerConflict } from '../../../src/modules/discovery/domain/compat.js';
import { createDatabase } from '../../../src/platform/db.js';
import { uuidv7 } from '../../../src/platform/ids.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../../platform/helpers.js';

/**
 * Phase 27, Stage 7: the shared visibility policy against the real SQL and filters. One viewer
 * and a pool of seeded students, each changed in one way (blocked either way, banned, ban
 * expired or lifted, pending profile, banned or deleted account, swiped and passed in every
 * direction, preferences, college and cluster, dealbreakers). For three viewer settings, every
 * target's real outcome on each surface must equal `decideVisibility` given the facts read back
 * from Postgres. Any difference is a bug.
 */
describe('visibility equivalence (Phase 27): real surfaces = shared policy', () => {
  /** @type {import('../../platform/helpers.js').Infra} */
  let infra;
  /** @type {import('../../../src/platform/db.js').Database} */
  let db;
  /** @type {import('../../../src/modules/discovery/ports.js').CandidateSource} */
  let source;
  /** @type {ReturnType<typeof makeEligibility>} */
  let eligibleAmong;
  /** @type {string} */
  let viewerId;
  /** @type {string[]} */
  let pool = [];
  /** @type {Record<string, string>} case name → target id */
  const cases = {};
  const today = new Date();
  const sql = () => infra.admin;
  const ADMIN = uuidv7();

  /** @param {string} id @param {Record<string, unknown>} fields */
  const setProfile = (id, fields) =>
    sql()`UPDATE profiles.profiles SET ${sql()(fields)} WHERE user_id = ${id}`;
  /** @param {string} swiper @param {string} target @param {0 | 1} direction */
  const swipe = (swiper, target, direction) =>
    sql()`INSERT INTO matching.swipes (swiper_id, target_id, direction)
      VALUES (${swiper}, ${target}, ${direction})`;
  /** @param {string} userId @param {{ expired?: boolean, lifted?: boolean }} [o] */
  const ban = (userId, o = {}) =>
    sql()`INSERT INTO safety.bans (id, user_id, reason, created_by, created_at, expires_at, lifted_at, lifted_by)
      VALUES (${uuidv7()}, ${userId}, 'test', ${ADMIN},
        now() - interval '2 days',
        ${o.expired ? sql()`now() - interval '1 day'` : null},
        ${o.lifted ? sql()`now() - interval '1 hour'` : null}, ${o.lifted ? ADMIN : null})`;

  /** Facts for each target, read straight from the tables (not through the code under test). */
  async function factsFor(/** @type {string[]} */ ids) {
    const rows = await sql()`
      SELECT p.user_id, p.college_id, p.cluster_id, p.discovery_cluster_id, p.college_filter,
        p.college_visibility, p.only_my_college, p.gender, p.interested_in,
        date_part('year', age(${today.toISOString().slice(0, 10)}::date, p.birth_date))::int AS age,
        p.min_age, p.max_age, p.looking_for, p.smoking, p.diet,
        CASE WHEN p.relationship_style_visibility = 'hidden' THEN NULL ELSE p.relationship_style END AS relationship_style,
        CASE WHEN p.relationship_style_visibility = 'hidden' THEN array_remove(p.dealbreakers, 'relationship_style')
          ELSE p.dealbreakers END AS dealbreakers,
        (p.status = 'active' AND EXISTS (SELECT 1 FROM identity.active_users_v u WHERE u.id = p.user_id)) AS active
      FROM profiles.profiles p WHERE p.user_id = ANY(${[viewerId, ...ids]}::uuid[])`;
    const person = (/** @type {any} */ r) => ({
      userId: r.user_id,
      collegeId: r.college_id,
      clusterId: r.cluster_id,
      discoveryClusterId: r.discovery_cluster_id,
      collegeFilter: r.college_filter,
      collegeVisibility: r.college_visibility,
      onlyMyCollege: r.only_my_college,
      gender: r.gender,
      interestedIn: r.interested_in,
      age: r.age,
      minAge: r.min_age,
      maxAge: r.max_age,
      lookingFor: r.looking_for,
      smoking: r.smoking,
      diet: r.diet,
      relationshipStyle: r.relationship_style,
      dealbreakers: r.dealbreakers ?? [],
      active: r.active,
    });
    const byId = new Map(rows.map((r) => [r.user_id, person(r)]));
    const viewer = /** @type {any} */ (byId.get(viewerId));
    const rel = await sql()`
      SELECT t.id,
        EXISTS (SELECT 1 FROM safety.block_pairs_v b WHERE b.user_id = ${viewerId} AND b.other_id = t.id) AS blocked,
        EXISTS (SELECT 1 FROM safety.active_bans_v n WHERE n.user_id = t.id
          AND (n.expires_at IS NULL OR n.expires_at > now())) AS banned,
        EXISTS (SELECT 1 FROM matching.seen_v s WHERE s.swiper_id = ${viewerId} AND s.target_id = t.id) AS swiped,
        (EXISTS (SELECT 1 FROM matching.seen_v s WHERE s.swiper_id = t.id AND s.target_id = ${viewerId})
          AND NOT EXISTS (SELECT 1 FROM matching.likes_in_v l WHERE l.user_id = ${viewerId} AND l.swiper_id = t.id)) AS passed
      FROM unnest(${ids}::uuid[]) AS t(id)`;
    return new Map(
      rel.map((r) => {
        const target = /** @type {any} */ (byId.get(r.id));
        /** @type {import('@vouch/domain/visibility').Facts} */
        const f = {
          viewer,
          target,
          viewerActive: viewer.active,
          targetActive: target.active,
          sameCluster: target.clusterId === (viewer.discoveryClusterId ?? viewer.clusterId),
          blocked: r.blocked,
          targetBanned: r.banned,
          viewerSwiped: r.swiped,
          targetPassedViewer: r.passed,
          dealbreakerConflict: dealbreakerConflict(viewer, target),
        };
        return [r.id, f];
      }),
    );
  }

  /** What each surface really does for every pool target. */
  async function realOutcomes() {
    const v = await source.viewer(viewerId, today);
    if (!v) throw new Error('viewer missing');
    // Deck build: the candidate SQL, then every candidate filter step (all must keep).
    const candidates = await source.candidates(v, today, 5000);
    const inPool = candidates.filter((c) => pool.includes(c.userId));
    const blockedAmong = async (/** @type {string} */ me, /** @type {readonly string[]} */ ids) =>
      new Set(
        (
          await sql()`SELECT other_id FROM safety.block_pairs_v
            WHERE user_id = ${me} AND other_id = ANY(${[...ids]}::uuid[])`
        ).map((r) => r.other_id),
      );
    const bannedAmong = async (/** @type {readonly string[]} */ ids) =>
      new Set(
        (
          await sql()`SELECT user_id FROM safety.active_bans_v
            WHERE user_id = ANY(${[...ids]}::uuid[]) AND (expires_at IS NULL OR expires_at > now())`
        ).map((r) => r.user_id),
      );
    let kept = inPool;
    for (const step of [
      excludeSelf(),
      excludeSwiped({ swipedAmong: source.swipedAmong }),
      excludeBlocked({ blockedAmong }),
      excludeInactive({ bannedAmong }),
      mutualPreferences(),
      sameCollege(),
      dealbreakers(),
    ]) {
      const out = /** @type {any} */ (await step.run({ viewer: v, candidates: kept }));
      kept = out.candidates;
    }
    const deck = new Set(kept.map((c) => c.userId));
    const read = await source.readCheck(viewerId, pool, today);
    const eligible = await eligibleAmong(viewerId, pool);
    const asMatch = new Set();
    for (const id of pool) {
      if ((await eligibleAmong(viewerId, [id], { seenExempt: new Set([id]) })).has(id)) {
        asMatch.add(id);
      }
    }
    return {
      deck,
      deck_read: new Set(read.allowed.keys()),
      eligible: new Set(eligible.keys()),
      radar: asMatch,
    };
  }

  beforeAll(async () => {
    infra = await startInfra();
    await seed(infra.admin);
    db = createDatabase({ url: infra.appUrl });
    source = createCandidateSource({ db, clustersOn: async () => false });
    eligibleAmong = makeEligibility({ source, clock: { now: () => today } });
    const [first] = await sql()`SELECT p.user_id FROM profiles.profiles p
      WHERE p.status = 'active' ORDER BY p.user_id LIMIT 1`;
    viewerId = first.user_id;
    await setProfile(viewerId, {
      college_filter: 'all_colleges',
      college_visibility: 'all_colleges',
      only_my_college: false,
      diet: 'non_vegetarian',
      dealbreakers: [],
    });
    const v = await source.viewer(viewerId, today);
    if (!v) throw new Error('viewer missing');
    const all = await source.candidates(v, today, 5000);
    const same = all.filter((c) => c.collegeId === v.collegeId);
    const otherCollegeRow = all.find((c) => c.collegeId !== v.collegeId);
    expect(same.length).toBeGreaterThan(30);
    pool = same.slice(0, 30).map((c) => c.userId);
    for (const id of pool)
      await setProfile(id, { dealbreakers: [], college_visibility: 'all_colleges' });

    let otherCollege = otherCollegeRow?.collegeId;
    if (!otherCollege) {
      otherCollege = uuidv7();
      await sql()`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
        VALUES (${otherCollege}, 'Phase 27 College', ARRAY['p27.test'], ${v.clusterId}, 'Pune')`;
    }
    const elsewhere = uuidv7();
    await sql()`INSERT INTO platform.campus_clusters (id, name, city)
      VALUES (${elsewhere}, 'Phase 27 Elsewhere', 'Elsewhere')`;
    const wantsNot = [0, 1, 2, 3].find(
      (g) => !(/** @type {readonly number[]} */ (v.interestedIn).includes(g)),
    );
    const notMe = [0, 1, 2, 3].find((g) => g !== v.gender);

    /** @type {[string, (id: string) => Promise<unknown>][]} */
    const changes = [
      ['plain', async () => {}],
      [
        'blocked by viewer',
        (id) =>
          sql()`INSERT INTO safety.blocks (blocker_id, blocked_id) VALUES (${viewerId}, ${id})`,
      ],
      [
        'blocked the viewer',
        (id) =>
          sql()`INSERT INTO safety.blocks (blocker_id, blocked_id) VALUES (${id}, ${viewerId})`,
      ],
      ['banned', (id) => ban(id)],
      ['ban expired', (id) => ban(id, { expired: true })],
      ['ban lifted', (id) => ban(id, { lifted: true })],
      ['profile pending', (id) => setProfile(id, { status: 'pending' })],
      [
        'account banned',
        (id) => sql()`UPDATE identity.users SET status = 'banned' WHERE id = ${id}`,
      ],
      [
        'account pending review',
        (id) => sql()`UPDATE identity.users SET status = 'pending_review' WHERE id = ${id}`,
      ],
      [
        'account deleted',
        (id) =>
          sql()`UPDATE identity.users SET status = 'deleted', deleted_at = now() WHERE id = ${id}`,
      ],
      ['viewer passed', (id) => swipe(viewerId, id, 0)],
      ['viewer liked', (id) => swipe(viewerId, id, 1)],
      ['passed the viewer', (id) => swipe(id, viewerId, 0)],
      ['liked the viewer', (id) => swipe(id, viewerId, 1)],
      [
        'liked each other',
        async (id) => {
          await swipe(id, viewerId, 1);
          await swipe(viewerId, id, 1);
        },
      ],
      [
        'gender the viewer does not want',
        (id) => (wantsNot === undefined ? Promise.resolve() : setProfile(id, { gender: wantsNot })),
      ],
      ['does not want the viewer', (id) => setProfile(id, { interested_in: [notMe] })],
      [
        'viewer too young for them',
        (id) => setProfile(id, { min_age: Math.min(v.age + 1, 99), max_age: 99 }),
      ],
      [
        'other college, visible to all',
        (id) => setProfile(id, { college_id: otherCollege, college_visibility: 'all_colleges' }),
      ],
      [
        'other college, my college only',
        (id) =>
          setProfile(id, {
            college_id: otherCollege,
            college_visibility: 'my_college',
            only_my_college: true,
          }),
      ],
      [
        'same college, my college only',
        (id) => setProfile(id, { college_visibility: 'my_college', only_my_college: true }),
      ],
      ['other cluster', (id) => setProfile(id, { cluster_id: elsewhere })],
      ['diet dealbreaker', (id) => setProfile(id, { dealbreakers: ['diet'], diet: 'vegan' })],
      [
        'dealbreaker they meet',
        (id) => setProfile(id, { dealbreakers: ['diet'], diet: 'non_vegetarian' }),
      ],
    ];
    changes.forEach(([name], i) => {
      cases[name] = /** @type {string} */ (pool[i]);
    });
    for (const [name, change] of changes) await change(cases[name]);
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await db?.end();
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  const VIEWER_SETTINGS = [
    [
      'all colleges',
      {
        college_filter: 'all_colleges',
        college_visibility: 'all_colleges',
        only_my_college: false,
      },
    ],
    [
      'filter: my college',
      { college_filter: 'my_college', college_visibility: 'all_colleges', only_my_college: false },
    ],
    [
      'visibility: my college (locks the filter)',
      { college_filter: 'all_colleges', college_visibility: 'my_college', only_my_college: true },
    ],
  ];

  for (const [label, settings] of VIEWER_SETTINGS) {
    it(`viewer on "${label}": deck build, deck read, eligibility and match-exempt eligibility match the policy`, async () => {
      await setProfile(viewerId, /** @type {any} */ (settings));
      const real = await realOutcomes();
      const facts = await factsFor(pool);
      /** @type {string[]} */
      const differences = [];
      /** @type {Record<string, number>} */
      const shown = {};
      const byId = new Map(Object.entries(cases).map(([name, id]) => [id, name]));
      for (const id of pool) {
        const f = /** @type {import('@vouch/domain/visibility').Facts} */ (facts.get(id));
        const expected = {
          deck: decideVisibility('deck', f),
          deck_read: decideVisibility('deck_read', f),
          eligible: decideVisibility('eligible', f),
          radar: decideVisibility('radar', {
            ...f,
            matched: true,
            radar: { viewer: 'all_students', target: 'all_students' },
          }),
        };
        for (const surface of /** @type {const} */ (['deck', 'deck_read', 'eligible', 'radar'])) {
          const got = real[surface].has(id);
          if (got) shown[surface] = (shown[surface] ?? 0) + 1;
          if (got !== expected[surface].visible) {
            differences.push(
              `${surface} / ${byId.get(id) ?? 'unchanged'}: real ${got}, policy ${expected[surface].visible} (${expected[surface].reason})`,
            );
          }
        }
      }
      expect(differences).toEqual([]);
      // The matrix is not vacuous: each surface shows some targets and hides others.
      for (const surface of ['deck', 'deck_read', 'eligible', 'radar']) {
        expect(shown[surface] ?? 0).toBeGreaterThan(0);
        expect(shown[surface] ?? 0).toBeLessThan(pool.length);
      }
    });
  }

  it('every change hid the target where the policy says it should (spot checks)', async () => {
    await setProfile(viewerId, /** @type {any} */ (VIEWER_SETTINGS[0]?.[1]));
    const real = await realOutcomes();
    for (const name of [
      'blocked by viewer',
      'blocked the viewer',
      'banned',
      'profile pending',
      'account banned',
      'account deleted',
      'other cluster',
      'diet dealbreaker',
    ]) {
      expect(real.eligible.has(/** @type {string} */ (cases[name]))).toBe(false);
    }
    for (const name of [
      'plain',
      'ban expired',
      'ban lifted',
      'liked the viewer',
      'dealbreaker they meet',
    ]) {
      expect(real.eligible.has(/** @type {string} */ (cases[name]))).toBe(true);
    }
    // Swipes: hidden from the deck and from plain eligibility, kept for a match.
    expect(real.deck.has(/** @type {string} */ (cases['viewer passed']))).toBe(false);
    expect(real.radar.has(/** @type {string} */ (cases['viewer passed']))).toBe(true);
    expect(real.eligible.has(/** @type {string} */ (cases['passed the viewer']))).toBe(false);
    expect(randomUUID()).toBeTruthy();
  });
});
