// @ts-check
/* eslint-disable security/detect-object-injection -- axis names come from the fixed grids below */
import { createHash } from 'node:crypto';
import { decideVisibility, eventVisible, profileView } from '@vouch/domain/visibility';
import { describe, expect, it } from 'vitest';
import { collegeAllowed, ownCollegeOnly } from '../../../src/modules/discovery/domain/college.js';
import { mutuallyInterested } from '../../../src/modules/discovery/domain/deck.js';
import { decideView } from '../../../src/modules/profiles/domain/privacy.js';

/**
 * Phase 27, Stage 7: the visibility matrix. Every combination of the facts each surface reads,
 * table-driven. `legacy` is the behaviour each surface had before the shared policy, written out
 * from the module code (SQL WHERE clauses and JS filters, file references beside each rule) and
 * built on the modules' own helpers; its outcome is pinned by a hash in
 * `__snapshots__/visibility-matrix.json`, captured before the refactor. The shared policy must
 * give the same answer for every row. Any difference is a bug.
 */

/**
 * All combinations of the given values (mixed radix).
 * @template {Record<string, readonly unknown[]>} T
 * @param {T} axes
 * @returns {Generator<{ [K in keyof T]: T[K][number] }>}
 */
function* product(axes) {
  const keys = Object.keys(axes);
  const sizes = keys.map((k) => /** @type {readonly unknown[]} */ (axes[k]).length);
  const total = sizes.reduce((a, b) => a * b, 1);
  for (let i = 0; i < total; i += 1) {
    /** @type {any} */
    const row = {};
    let rest = i;
    keys.forEach((k, j) => {
      row[k] = /** @type {readonly unknown[]} */ (axes[k])[rest % sizes[j]];
      rest = Math.floor(rest / sizes[j]);
    });
    yield row;
  }
}

const B = /** @type {const} */ ([false, true]);
const SETTING = /** @type {const} */ (['my_college', 'all_colleges']);
/** Target preferences against the viewer (a 20-year-old, gender 0, wants gender 1 aged 18–25). */
const PREFS = /** @type {const} */ (['ok', 'gender', 'age', 'their_range']);
const PREFS_SHORT = /** @type {const} */ (['ok', 'gender']);

/** @param {{ sameCollege: boolean, filter: string, vis: string, tvis: string, visiting: boolean, prefs: string }} r */
function people(r) {
  const viewer = {
    collegeId: 'college-a',
    clusterId: 'cluster-1',
    discoveryClusterId: r.visiting ? 'cluster-2' : null,
    collegeFilter: /** @type {any} */ (r.filter),
    collegeVisibility: /** @type {any} */ (r.vis),
    gender: 0,
    interestedIn: [1],
    age: 20,
    minAge: 18,
    maxAge: 25,
  };
  const target = {
    collegeId: r.sameCollege ? 'college-a' : 'college-b',
    clusterId: 'cluster-1',
    discoveryClusterId: null,
    collegeVisibility: /** @type {any} */ (r.tvis),
    gender: r.prefs === 'gender' ? 0 : 1,
    interestedIn: [0],
    age: r.prefs === 'age' ? 28 : 21,
    minAge: r.prefs === 'their_range' ? 22 : 18,
    maxAge: 30,
  };
  return { viewer, target };
}

const COLLEGE = { sameCollege: B, filter: SETTING, vis: SETTING, tvis: SETTING, visiting: B };

// ---- Before the shared policy, surface by surface ------------------------------------------

/** discovery: candidate SQL (candidate-source.js `candidates`) + candidateFilters steps. */
const legacyDeck = (/** @type {any} */ r) => {
  const { viewer, target } = people(r);
  return (
    !r.self && // excludeSelf, `c.user_id <> viewer`
    r.viewerActive && // `source.viewer` (candidates_v + active_users_v) or PROFILE_INCOMPLETE
    r.targetActive && // candidates_v JOIN active_users_v
    r.sameCluster && // effective cluster (visiting)
    !r.blocked && // NOT EXISTS block_pairs_v; excludeBlocked
    !r.banned && // excludeInactive (bannedAmong)
    !r.swiped && // NOT EXISTS seen_v; excludeSwiped
    mutuallyInterested(viewer, target) && // SQL gender/age; mutualPreferences
    collegeAllowed(viewer, target) && // SQL college rules; sameCollege
    !r.dealbreaker // dealbreakers step
  );
};

/** discovery: `readCheck` (candidate-source.js), one statement at serve time. */
const legacyDeckRead = (/** @type {any} */ r) => {
  const { viewer, target } = people(r);
  const ownOnly =
    viewer.collegeVisibility === 'my_college' ||
    (viewer.collegeFilter === 'my_college' && !r.visiting);
  return (
    !r.self &&
    r.viewerActive &&
    r.targetActive &&
    r.sameCluster &&
    (!ownOnly || target.collegeId === viewer.collegeId) &&
    (target.collegeVisibility === 'all_colleges' || target.collegeId === viewer.collegeId) &&
    !r.blocked &&
    !r.banned &&
    !r.swiped
  );
};

/** discovery: cold deck (`clusterPool` + JS filters, then `take` → readCheck). */
const legacyCold = (/** @type {any} */ r) => {
  const { viewer, target } = people(r);
  return (
    !r.self &&
    r.viewerActive &&
    r.targetActive &&
    r.sameCluster &&
    mutuallyInterested(viewer, target) &&
    collegeAllowed(viewer, target) &&
    !r.swiped &&
    !r.blocked &&
    !r.banned
  );
};

/** discovery `eligibleAmong` (eligibility.js + candidate-source.js `eligibleAmong`). */
const legacyEligible = (/** @type {any} */ r, /** @type {boolean} */ exempt) => {
  const { viewer, target } = people(r);
  const homeOwnOnly = ownCollegeOnly({ ...viewer, discoveryClusterId: null });
  return (
    !r.self &&
    r.viewerActive &&
    r.targetActive &&
    r.sameCluster && // `c.cluster_id = viewer.clusterId` (home)
    (!homeOwnOnly || target.collegeId === viewer.collegeId) &&
    (target.collegeVisibility === 'all_colleges' || target.collegeId === viewer.collegeId) &&
    !r.blocked &&
    !r.banned &&
    (exempt || (!r.swiped && !r.passed)) &&
    mutuallyInterested(viewer, target) &&
    !r.dealbreaker
  );
};

/** radar.js `computeNearby`: restriction, `allows` both sides, then eligibleAmong. */
const legacyRadar = (/** @type {any} */ r) => {
  const allows = (/** @type {string} */ v, /** @type {boolean} */ m) =>
    v === 'all_students' || (v === 'matches_only' && m);
  return (
    !r.restricted &&
    allows(r.radarViewer, r.matched) &&
    allows(r.radarTarget, r.matched) &&
    legacyEligible(r, r.matched)
  );
};

/** search stores.js candidate SQL + search.js `eligible`. */
const legacySearch = (/** @type {any} */ r) => {
  const sameCollege = r.sameCollege;
  return (
    !r.self &&
    r.viewerActive && // PROFILE_INCOMPLETE otherwise
    (r.discoverability === 'my_college' || r.discoverability === 'all_colleges') &&
    (sameCollege || (r.discoverability === 'all_colleges' && r.cross)) &&
    !r.restricted &&
    !r.passed &&
    legacyEligible(r, r.matched || r.swiped)
  );
};

/** events common.js `canSee`. */
const legacyEvent = (/** @type {any} */ r) => {
  if (r.isHost) return true;
  if (!r.tierOn) return false;
  if (r.join === 'approved') return ['live', 'ended', 'cancelled'].includes(r.status);
  if (r.status !== 'live' && r.status !== 'ended') return false;
  if (r.audience === 'my_college' && !r.sameCollege) return false;
  if (r.womenOnly && !r.woman) return false;
  return !r.blocked && !r.hostBanned;
};

// ---- The policy, given the same facts --------------------------------------------------------

/** @param {any} r @returns {import('@vouch/domain/visibility').Facts} */
const facts = (r) => ({
  ...people(r),
  self: r.self ?? false,
  viewerActive: r.viewerActive ?? true,
  targetActive: r.targetActive ?? true,
  sameCluster: r.sameCluster ?? true,
  blocked: r.blocked ?? false,
  targetBanned: r.banned ?? false,
  matched: r.matched ?? false,
  viewerSwiped: r.swiped ?? false,
  targetPassedViewer: r.passed ?? false,
  dealbreakerConflict: r.dealbreaker ?? false,
  targetRestricted: r.restricted ?? false,
  radar: { viewer: r.radarViewer, target: r.radarTarget },
  search: { discoverability: r.discoverability, crossCollege: r.cross ?? false },
});

/** Defaults for the axes a grid does not vary. */
const DEFAULTS = {
  self: false,
  viewerActive: true,
  targetActive: true,
  sameCluster: true,
  blocked: false,
  banned: false,
  swiped: false,
  passed: false,
  matched: false,
  dealbreaker: false,
  restricted: false,
  prefs: 'ok',
};

const DECK_AXES = {
  self: B,
  viewerActive: B,
  targetActive: B,
  sameCluster: B,
  blocked: B,
  banned: B,
  swiped: B,
  prefs: PREFS,
  dealbreaker: B,
  ...COLLEGE,
};

/** @type {{ name: string, axes: Record<string, readonly unknown[]>, legacy: (r: any) => boolean | string, policy: (r: any) => boolean | string }[]} */
const GRIDS = [
  {
    name: 'deck',
    axes: DECK_AXES,
    legacy: legacyDeck,
    policy: (r) => decideVisibility('deck', facts(r)).visible,
  },
  {
    name: 'deck_read',
    axes: DECK_AXES,
    legacy: legacyDeckRead,
    policy: (r) => decideVisibility('deck_read', facts(r)).visible,
  },
  {
    name: 'cold_deck',
    axes: DECK_AXES,
    legacy: legacyCold,
    policy: (r) => decideVisibility('cold_deck', facts(r)).visible,
  },
  {
    name: 'eligible',
    axes: {
      viewerActive: B,
      targetActive: B,
      sameCluster: B,
      blocked: B,
      banned: B,
      swiped: B,
      passed: B,
      prefs: PREFS,
      dealbreaker: B,
      ...COLLEGE,
    },
    legacy: (r) => legacyEligible(r, false),
    policy: (r) => decideVisibility('eligible', facts(r)).visible,
  },
  {
    name: 'radar',
    axes: {
      restricted: B,
      matched: B,
      radarViewer: ['off', 'matches_only', 'all_students'],
      radarTarget: ['off', 'matches_only', 'all_students'],
      targetActive: B,
      blocked: B,
      banned: B,
      swiped: B,
      passed: B,
      prefs: PREFS_SHORT,
      ...COLLEGE,
    },
    legacy: legacyRadar,
    policy: (r) => decideVisibility('radar', facts(r)).visible,
  },
  {
    name: 'search',
    axes: {
      discoverability: [null, 'nobody', 'my_college', 'all_colleges'],
      cross: B,
      restricted: B,
      matched: B,
      swiped: B,
      passed: B,
      blocked: B,
      targetActive: B,
      viewerActive: B,
      prefs: PREFS_SHORT,
      ...COLLEGE,
    },
    legacy: legacySearch,
    policy: (r) => decideVisibility('search', facts(r)).visible,
  },
  {
    name: 'profile',
    axes: {
      self: B,
      active: B,
      banned: B,
      blocked: B,
      matched: B,
      mode: ['public', 'private', null],
    },
    legacy: (r) => /** @type {any} */ (decideView(r)),
    policy: (r) => /** @type {any} */ (profileView(r)),
  },
  {
    name: 'event',
    axes: {
      isHost: B,
      tierOn: B,
      join: [null, 'pending', 'approved'],
      status: ['draft', 'live', 'ended', 'cancelled'],
      audience: ['all', 'my_college'],
      sameCollege: B,
      womenOnly: B,
      woman: B,
      blocked: B,
      hostBanned: B,
    },
    legacy: legacyEvent,
    policy: (r) => eventVisible(r),
  },
];

describe('visibility matrix (Phase 27): the shared policy equals the behaviour before it', () => {
  /** @type {Record<string, { rows: number, visible: number, sha256: string }>} */
  const summary = {};

  for (const grid of GRIDS) {
    it(`${grid.name}: every combination gives the same answer`, () => {
      let out = '';
      let visible = 0;
      /** @type {any[]} */
      const differences = [];
      for (const axisRow of product(grid.axes)) {
        const r = { ...DEFAULTS, ...axisRow };
        const before = grid.legacy(r);
        const after = grid.policy(r);
        const code = typeof before === 'string' ? before[0] : before ? '1' : '0';
        out += code;
        if (before === true || before === 'full' || before === 'preview') visible += 1;
        if (before !== after && differences.length < 5) differences.push({ r, before, after });
      }
      expect(differences).toEqual([]);
      summary[grid.name] = {
        rows: out.length,
        visible,
        sha256: createHash('sha256').update(out).digest('hex'),
      };
    });
  }

  it('the captured behaviour is unchanged (hash per surface)', async () => {
    await expect(`${JSON.stringify(summary, null, 2)}\n`).toMatchFileSnapshot(
      '__snapshots__/visibility-matrix.json',
    );
  });

  it('the policy names the first rule that refused', () => {
    const base = facts({
      ...DEFAULTS,
      ...people({
        sameCollege: true,
        filter: 'all_colleges',
        vis: 'all_colleges',
        tvis: 'all_colleges',
        visiting: false,
        prefs: 'ok',
      }),
      sameCollege: true,
      filter: 'all_colleges',
      vis: 'all_colleges',
      tvis: 'all_colleges',
      visiting: false,
    });
    expect(decideVisibility('deck', base)).toEqual({ visible: true, reason: null });
    expect(decideVisibility('deck', { ...base, blocked: true, targetBanned: true })).toEqual({
      visible: false,
      reason: 'blocked',
    });
    expect(
      decideVisibility('search', { ...base, search: { discoverability: 'nobody' } }).reason,
    ).toBe('not_discoverable');
    expect(
      decideVisibility('radar', {
        ...base,
        radar: { viewer: 'matches_only', target: 'all_students' },
      }).reason,
    ).toBe('radar_viewer_setting');
    expect(() => decideVisibility(/** @type {any} */ ('nope'), base)).toThrow('unknown surface');
  });
});
