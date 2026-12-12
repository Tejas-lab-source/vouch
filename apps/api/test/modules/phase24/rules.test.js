// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { collegeAllowed, ownCollegeOnly } from '../../../src/modules/discovery/domain/college.js';
import { reasonsFor } from '../../../src/modules/discovery/domain/reasons.js';
import { BUILD_PRIORITY } from '../../../src/modules/discovery/domain/deck.js';
import {
  ELIGIBILITY_FIELDS,
  makeDiscoveryConsumers,
  TUNING_FIELDS,
} from '../../../src/modules/discovery/application/consumers.js';
import { createBuildQueue } from '../../../src/modules/discovery/adapters/jobs/builds.js';
import { makeBuildDeck } from '../../../src/modules/discovery/application/build-deck.js';
import { makeProfileConsumers } from '../../../src/modules/profiles/application/events.js';
import { profileStateOf } from '../../../src/modules/profiles/domain/profile-state.js';
import { effectiveSettings } from '../../../src/modules/profiles/application/discovery-settings.js';

const K1 = 'cluster-1';
const K2 = 'cluster-2';

/** @param {Partial<import('../../../src/modules/discovery/domain/college.js').CollegePerson>} p */
const person = (p) => ({
  collegeId: 'c1',
  clusterId: K1,
  collegeFilter: /** @type {const} */ ('all_colleges'),
  collegeVisibility: /** @type {const} */ ('all_colleges'),
  discoveryClusterId: null,
  ...p,
});

describe('college filter and visibility (ADR 0115)', () => {
  // Viewer filter × viewer visibility × candidate visibility × same/other college.
  const cases = /** @type {const} */ ([
    // [viewer filter, viewer visibility, candidate visibility, same college, shown]
    ['all_colleges', 'all_colleges', 'all_colleges', false, true],
    ['all_colleges', 'all_colleges', 'my_college', false, false],
    ['my_college', 'all_colleges', 'all_colleges', false, false],
    ['my_college', 'all_colleges', 'my_college', false, false],
    // D14: my own visibility my_college locks the filter on.
    ['all_colleges', 'my_college', 'all_colleges', false, false],
    ['all_colleges', 'my_college', 'my_college', false, false],
    // The same college always passes the college rule (other rules still apply).
    ['all_colleges', 'all_colleges', 'my_college', true, true],
    ['my_college', 'all_colleges', 'all_colleges', true, true],
    ['all_colleges', 'my_college', 'my_college', true, true],
    ['my_college', 'my_college', 'my_college', true, true],
  ]);
  for (const [filter, mine, theirs, same, shown] of cases) {
    it(`filter=${filter} mine=${mine} theirs=${theirs} same=${same} → ${shown}`, () => {
      const viewer = person({ collegeFilter: filter, collegeVisibility: mine });
      const candidate = person({ collegeId: same ? 'c1' : 'c2', collegeVisibility: theirs });
      expect(collegeAllowed(viewer, candidate)).toBe(shown);
    });
  }

  it('the filter applies only in the home cluster; visibility my_college applies everywhere', () => {
    const away = person({ collegeFilter: 'my_college', discoveryClusterId: K2 });
    expect(ownCollegeOnly(away)).toBe(false);
    const locked = person({ collegeVisibility: 'my_college', discoveryClusterId: K2 });
    expect(ownCollegeOnly(locked)).toBe(true);
  });

  it('falls back to the deprecated onlyMyCollege for an older candidate', () => {
    const viewer = person({});
    const old = { collegeId: 'c2', onlyMyCollege: true };
    expect(collegeAllowed(viewer, old)).toBe(false);
  });
});

describe('effective discovery settings (ADR 0113)', () => {
  const profile = /** @type {any} */ ({
    clusterId: K1,
    discoveryClusterId: K2,
    collegeFilter: 'my_college',
    collegeVisibility: 'all_colleges',
  });
  it('with the flag off everyone discovers at home (the kill switch)', () => {
    expect(effectiveSettings(profile, false)).toMatchObject({ discoveryClusterId: null });
  });
  it('with the flag on the chosen cluster applies', () => {
    expect(effectiveSettings(profile, true)).toMatchObject({ discoveryClusterId: K2 });
  });
});

describe('"same campus" reason (ADR 0113)', () => {
  const base = /** @type {any} */ ({ interests: [], languages: [], createdAt: '2020-01-01' });
  const now = new Date('2026-12-01');
  it('is given only when both share a home cluster', () => {
    const viewer = { ...base, collegeId: 'a', clusterId: K1 };
    expect(
      reasonsFor(viewer, { ...base, collegeId: 'b', clusterId: K1 }, { now, newUserDays: 7 }),
    ).toEqual([{ kind: 'same_campus' }]);
    expect(
      reasonsFor(viewer, { ...base, collegeId: 'b', clusterId: K2 }, { now, newUserDays: 7 }),
    ).toEqual([]);
  });
});

describe('profileState (ADR 0117)', () => {
  const allDone = /** @type {string[]} */ ([]);
  const optional = { lifestyle: true };
  it('counts 9 items and rounds down; in-review photos do not count', () => {
    const state = profileStateOf(
      { status: 'pending' },
      ['photos', 'bio'],
      { approved: 1, inReview: 1 },
      optional,
    );
    expect(state.completion).toMatchObject({ done: 7, total: 9, percent: 77 });
    const photos = state.completion.items.find((i) => i.key === 'photos');
    expect(photos).toMatchObject({ state: 'in_review', action: 'add_photos' });
    expect(state.completion.items.find((i) => i.key === 'bio')?.state).toBe('missing');
    expect(state.completion.optional.find((i) => i.key === 'lifestyle')?.state).toBe('done');
  });

  it('a report shows only "under review", never the reason, whatever else applies', () => {
    const state = profileStateOf(
      { status: 'hidden', hiddenReasons: ['no_cover', 'report', 'graduation'] },
      allDone,
      { approved: 2, inReview: 0 },
      {},
    );
    expect(state.status).toBe('under_review');
    expect(state.hidden).toEqual({ reason: 'under_review', action: null });
  });

  it.each([
    ['priority_report', 'under_review', null],
    ['verification_request', 'complete_verification', 'open_verification'],
    ['graduation', 'reverify_student', 'open_reverification'],
    ['reverification', 'reverify_student', 'open_reverification'],
    ['no_cover', 'choose_cover_photo', 'choose_cover_photo'],
  ])('%s is shown as %s', (code, reason, action) => {
    const state = profileStateOf(
      { status: 'hidden', hiddenReasons: [code] },
      allDone,
      { approved: 2, inReview: 0 },
      {},
    );
    expect(state.hidden).toEqual({ reason, action });
  });

  it('account_deleted is never shown; a hidden profile with no safe reason reads "under review"', () => {
    const state = profileStateOf(
      { status: 'hidden', hiddenReasons: ['account_deleted'] },
      allDone,
      { approved: 2, inReview: 0 },
      {},
    );
    expect(JSON.stringify(state)).not.toContain('deleted');
    expect(state.hidden?.reason).toBe('under_review');
  });

  it('a pending profile that was active before the upgrade asks to update it', () => {
    const state = profileStateOf(
      { status: 'pending', hiddenReasons: ['profile_upgrade'] },
      ['prompts'],
      { approved: 2, inReview: 0 },
      {},
    );
    expect(state).toMatchObject({ status: 'pending', hidden: { reason: 'update_profile' } });
  });

  it('the activation screen is due once, after activation, until seen', () => {
    const at = new Date('2026-12-01');
    const due = profileStateOf(
      { status: 'active', activatedAt: at },
      allDone,
      { approved: 2, inReview: 0 },
      {},
    );
    expect(due).toMatchObject({ showActivation: true, activatedAt: at.toISOString() });
    const seen = profileStateOf(
      { status: 'active', activatedAt: at, activationSeenAt: at },
      allDone,
      { approved: 2, inReview: 0 },
      {},
    );
    expect(seen.showActivation).toBe(false);
  });
});

describe('rebuild triggers (ADR 0120)', () => {
  it('eligibility fields rebuild at once; tuning fields are coalesced', () => {
    for (const field of [
      'lookingFor',
      'dealbreakers',
      'discoveryCluster',
      'collegeFilter',
      'collegeVisibility',
    ]) {
      expect(ELIGIBILITY_FIELDS.has(field)).toBe(true);
    }
    for (const field of ['interests', 'lifestyle', 'languages', 'relationshipStyle']) {
      expect(TUNING_FIELDS.has(field)).toBe(true);
      expect(ELIGIBILITY_FIELDS.has(field)).toBe(false);
    }
    expect(BUILD_PRIORITY.settings_changed).toBe(BUILD_PRIORITY.eligibility_changed);
    expect(BUILD_PRIORITY.profile_tuned).toBeGreaterThan(BUILD_PRIORITY.settings_changed);
  });

  /** @param {Record<string, unknown>} [overrides] */
  const consumersWith = (overrides = {}) => {
    const builds = { enqueueBuild: vi.fn(async () => {}) };
    const decks = { drop: vi.fn(async () => {}), invalidate: vi.fn(async () => {}) };
    const consumers = makeDiscoveryConsumers(
      /** @type {any} */ ({ builds, decks, logger: { info() {}, warn() {} }, ...overrides }),
    );
    return { consumers, builds, decks };
  };

  it('a profile edit queues the right kind of build', async () => {
    const { consumers, builds } = consumersWith();
    await consumers.onProfileUpdated({
      userId: 'u',
      status: 'active',
      changed: ['interests'],
    });
    await consumers.onProfileUpdated({
      userId: 'u',
      status: 'active',
      changed: ['lookingFor'],
    });
    await consumers.onProfileUpdated({
      userId: 'u',
      status: 'active',
      changed: ['bio'],
    });
    expect(builds.enqueueBuild.mock.calls).toEqual([
      ['u', 'profile_tuned'],
      ['u', 'eligibility_changed'],
    ]);
  });

  it('a settings change invalidates the deck for that version, then rebuilds', async () => {
    const { consumers, builds, decks } = consumersWith();
    await consumers.onSettingsChanged({ userId: 'u', version: 7 });
    expect(decks.invalidate).toHaveBeenCalledWith('u', 7);
    expect(builds.enqueueBuild).toHaveBeenCalledWith('u', 'settings_changed');
  });

  it('ranking-only builds wait (debounce); an urgent request starts a waiting build now', async () => {
    /** @type {any[]} */
    const added = [];
    const job = {
      opts: { priority: 5, delay: 30_000 },
      changePriority: vi.fn(async () => {}),
      promote: vi.fn(async () => {}),
    };
    const jobs = /** @type {any} */ ({
      add: vi.fn(async (_name, _data, opts) => {
        added.push(opts);
        return job;
      }),
    });
    const queue = createBuildQueue({ jobs, debounceSeconds: 30 });
    await queue.enqueueBuild('u', 'profile_tuned');
    expect(added[0]).toMatchObject({ jobId: 'deck-u', delay: 30_000, priority: 5 });
    await queue.enqueueBuild('u', 'settings_changed');
    expect(added[1].delay).toBeUndefined();
    expect(job.changePriority).toHaveBeenCalledWith({ priority: 2 });
    expect(job.promote).toHaveBeenCalled();
  });
});

describe('first name at sign-up (ADR 0119)', () => {
  /** @param {string | undefined} firstName */
  const created = async (firstName) => {
    /** @type {any[]} */
    const calls = [];
    const consumers = makeProfileConsumers(
      /** @type {any} */ ({
        createEmptyProfile: async (/** @type {any} */ _stores, /** @type {any} */ user) => {
          calls.push(user);
          return true;
        },
        clock: { now: () => new Date() },
      }),
    );
    await consumers.onUserCreated(
      {
        userId: 'u',
        collegeId: 'c',
        clusterId: 'k',
        birthDate: '2004-01-01',
        ...(firstName === undefined ? {} : { firstName }),
      },
      /** @type {any} */ ({ stores: {} }),
    );
    return calls[0];
  };

  it('keeps a plain first name', async () => {
    expect((await created('  Asha ')).name).toBe('Asha');
  });
  it('drops a name that breaks the text rules (a phone number) — the profile asks again', async () => {
    expect((await created('call 9876543210')).name).toBeNull();
  });
  it('an older client without a first name still creates the profile', async () => {
    expect(await created(undefined)).toMatchObject({ userId: 'u', name: null });
  });
});

describe('deck build failures are counted by reason (Phase 24 alert)', () => {
  it('counts a failed build and rethrows, so the job retries', async () => {
    /** @type {any[]} */
    const counted = [];
    const buildDeck = makeBuildDeck(
      /** @type {any} */ ({
        source: {
          viewer: async () => {
            throw new Error('db down');
          },
        },
        clock: { now: () => new Date('2026-12-12T10:00:00Z') },
        metrics: { count: (/** @type {any[]} */ ...args) => counted.push(args) },
      }),
    );
    await expect(buildDeck({ userId: 'u', reason: 'settings_changed' })).rejects.toThrow('db down');
    expect(counted).toEqual([
      ['vouch_deck_build_failures_total', expect.any(String), { reason: 'settings_changed' }],
    ]);
  });
});
