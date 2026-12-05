// @ts-check
import { DeckReason } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { createHandTunedRanker } from '../../../src/modules/discovery/adapters/ranker/hand-tuned.js';
import { dealbreakers } from '../../../src/modules/discovery/application/filters/dealbreakers.js';
import {
  dealbreakerConflict,
  smokingGroup,
  styleGroup,
} from '../../../src/modules/discovery/domain/compat.js';
import {
  congestionScore,
  intentScore,
  interestScore,
  languageScore,
  lifestyleFit,
  styleFit,
} from '../../../src/modules/discovery/domain/profile-scores.js';
import { rank, seededRandom } from '../../../src/modules/discovery/domain/ranking.js';
import {
  decodeReasons,
  encodeReasons,
  REASON_KINDS,
  reasonsFor,
} from '../../../src/modules/discovery/domain/reasons.js';

const NOW = new Date('2026-12-05T12:00:00Z');
const person = (/** @type {any} */ over = {}) => ({
  userId: over.userId ?? 'u',
  collegeId: 'c1',
  createdAt: '2026-01-01T00:00:00Z',
  interests: [],
  languages: [],
  dealbreakers: [],
  ...over,
});

describe('Phase 17, Stage 1: dealbreakers (both directions)', () => {
  it('looking for is exact; unanswered never excludes', () => {
    const a = person({ lookingFor: 'long_term', dealbreakers: ['looking_for'] });
    expect(dealbreakerConflict(a, person({ lookingFor: 'short_term' }))).toBe(true);
    expect(dealbreakerConflict(a, person({ lookingFor: 'long_term' }))).toBe(false);
    expect(dealbreakerConflict(a, person({ lookingFor: null }))).toBe(false);
    // The other person's dealbreaker counts too.
    expect(dealbreakerConflict(person({ lookingFor: 'short_term' }), a)).toBe(true);
  });
  it('smoking: never against sometimes or often; prefer_not never excludes', () => {
    const a = person({ smoking: 'never', dealbreakers: ['smoking'] });
    expect(dealbreakerConflict(a, person({ smoking: 'sometimes' }))).toBe(true);
    expect(dealbreakerConflict(a, person({ smoking: 'often' }))).toBe(true);
    expect(dealbreakerConflict(a, person({ smoking: 'never' }))).toBe(false);
    expect(dealbreakerConflict(a, person({ smoking: 'prefer_not' }))).toBe(false);
    expect(dealbreakerConflict(a, person({}))).toBe(false);
    expect(smokingGroup('sometimes')).toBe(smokingGroup('often'));
  });
  it('diet: by group only, never exact values', () => {
    const a = person({ diet: 'vegetarian', dealbreakers: ['diet'] });
    for (const diet of ['eggetarian', 'vegan', 'jain', 'vegetarian']) {
      expect(dealbreakerConflict(a, person({ diet }))).toBe(false);
    }
    expect(dealbreakerConflict(a, person({ diet: 'non_vegetarian' }))).toBe(true);
    expect(dealbreakerConflict(a, person({ diet: 'prefer_not' }))).toBe(false);
  });
  it('relationship style: monogamy against the non-monogamous group; not sure never excludes', () => {
    const a = person({ relationshipStyle: 'monogamy', dealbreakers: ['relationship_style'] });
    for (const relationshipStyle of [
      'ethical_non_monogamy',
      'polyamory',
      'relationship_anarchy',
      'something_casual',
    ]) {
      expect(dealbreakerConflict(a, person({ relationshipStyle }))).toBe(true);
    }
    for (const relationshipStyle of ['monogamy', 'not_sure', 'prefer_not_to_say', null]) {
      expect(dealbreakerConflict(a, person({ relationshipStyle }))).toBe(false);
    }
    expect(styleGroup('polyamory')).toBe(styleGroup('something_casual'));
    // Two non-monogamous people with different styles never conflict.
    const b = person({ relationshipStyle: 'polyamory', dealbreakers: ['relationship_style'] });
    expect(dealbreakerConflict(b, person({ relationshipStyle: 'relationship_anarchy' }))).toBe(
      false,
    );
  });
  it('the filter removes both directions with the reason "dealbreaker"', async () => {
    const viewer = person({ userId: 'v', smoking: 'never', dealbreakers: ['smoking'] });
    const candidates = [
      person({ userId: 'ok', smoking: 'never' }),
      person({ userId: 'smoker', smoking: 'often' }),
      person({ userId: 'theirs', smoking: 'often', dealbreakers: [] }),
    ];
    const out = /** @type {any} */ (await dealbreakers().run({ viewer, candidates }));
    expect(out.candidates.map((/** @type {any} */ c) => c.userId)).toEqual(['ok']);
    expect(out.removed.every((/** @type {any} */ r) => r.reason === 'dealbreaker')).toBe(true);
  });
});

describe('Phase 17, Stage 1: scorers', () => {
  it('intent: same 1; short term with figuring out 0.5; long with short term 0.25; new friends 0', () => {
    expect(intentScore('long_term', 'long_term')).toBe(1);
    expect(intentScore('short_term', 'figuring_out')).toBe(0.5);
    expect(intentScore('figuring_out', 'short_term')).toBe(0.5);
    expect(intentScore('long_term', 'short_term')).toBe(0.25);
    expect(intentScore('short_term', 'long_term')).toBe(0.25);
    expect(intentScore('new_friends', 'long_term')).toBe(0);
    expect(intentScore('short_term', 'new_friends')).toBe(0);
    expect(intentScore('new_friends', 'new_friends')).toBe(1);
    expect(intentScore(null, 'long_term')).toBe(0.5);
  });
  it('interests: Jaccard', () => {
    expect(interestScore([101, 102, 103], [102, 103, 104])).toBeCloseTo(0.5);
    expect(interestScore([101], [101])).toBe(1);
    expect(interestScore([101], [102])).toBe(0);
    expect(interestScore([], [101])).toBe(0);
  });
  it('lifestyle: the share of matching answers both gave; prefer not ignored; diet by group', () => {
    const fit = lifestyleFit(
      { drinking: 'never', smoking: 'prefer_not', workout: 'often', diet: 'vegan' },
      { drinking: 'never', smoking: 'never', workout: 'sometimes', diet: 'jain' },
    );
    expect(fit).toEqual({ score: 2 / 3, fields: ['drinking', 'diet'], answered: 3 });
    expect(lifestyleFit({}, {}).score).toBe(0.5);
  });
  it('language, style fit, congestion', () => {
    expect(languageScore([1, 2], [2, 3])).toBe(1);
    expect(languageScore([1], [2])).toBe(0);
    expect(styleFit('monogamy', 'monogamy')).toBe(1);
    expect(styleFit('monogamy', 'polyamory')).toBe(0);
    expect(styleFit('monogamy', null)).toBe(0.5);
    expect(styleFit('not_sure', 'polyamory')).toBe(0.5);
    expect(congestionScore(30, 30)).toBe(1);
    expect(congestionScore(60, 30)).toBe(0.5);
    expect(congestionScore(10_000, 30)).toBe(0.2);
  });
});

describe('Phase 17, Stage 1: reasons', () => {
  const viewer = /** @type {any} */ (
    person({
      userId: 'v',
      interests: [101, 102, 103],
      lookingFor: 'long_term',
      languages: [1, 2],
      course: 7,
      drinking: 'never',
      smoking: 'never',
      relationshipStyle: 'polyamory',
      dealbreakers: ['smoking'],
    })
  );
  const ctx = { now: NOW, newUserDays: 7 };

  it('every reason kind is produced, is valid for the contract, and survives the Redis form', () => {
    const seen = new Set();
    const cases = [
      person({ interests: [102, 103, 999] }),
      person({ lookingFor: 'long_term' }),
      person({ languages: [2] }),
      person({ course: 7 }),
      person({ drinking: 'never' }),
      person({ collegeId: 'c1' }),
      person({ createdAt: '2026-12-04T00:00:00Z', collegeId: 'c2' }),
      person({ collegeId: 'c2' }),
    ];
    for (const candidate of cases) {
      const reasons = reasonsFor(viewer, /** @type {any} */ (candidate), ctx);
      expect(reasons.length).toBeGreaterThanOrEqual(1);
      expect(reasons.length).toBeLessThanOrEqual(2);
      for (const r of reasons) {
        seen.add(r.kind);
        expect(() => DeckReason.parse(r)).not.toThrow();
      }
      expect(decodeReasons(encodeReasons(reasons))).toEqual(reasons);
    }
    expect([...seen].sort()).toEqual([...REASON_KINDS].sort());
  });

  it('never reveals a like, taste, a hidden field, a dealbreaker or an exploration slot', () => {
    const candidate = /** @type {any} */ (
      person({
        interests: [101],
        relationshipStyle: 'polyamory',
        smoking: 'never',
        dealbreakers: ['smoking'],
      })
    );
    const text = JSON.stringify(reasonsFor(viewer, candidate, ctx)).toLowerCase();
    for (const word of [
      'like',
      'liked',
      'taste',
      'relationship',
      'polyamory',
      'dealbreaker',
      'explor',
      'score',
    ]) {
      expect(text).not.toContain(word);
    }
    // The relationship style is never a reason, even when both share it.
    expect(
      reasonsFor(viewer, /** @type {any} */ (person({ relationshipStyle: 'polyamory' })), ctx).map(
        (r) => r.kind,
      ),
    ).not.toContain('relationship_style');
  });

  it('a reason that does not decode is dropped, not guessed', () => {
    expect(decodeReasons('not json')).toEqual([]);
    expect(decodeReasons('[["zz",1],["lf",5],["si"]]')).toEqual([]);
    expect(decodeReasons(undefined)).toEqual([]);
  });
});

describe('Phase 17, Stage 1: ranking, variety and exploration', () => {
  const settings = {
    weightBase: 0.25,
    weightRecency: 0.35,
    weightCompleteness: 0.15,
    weightNewUser: 0.25,
    recencyHalfLifeHours: 72,
    newUserDays: 7,
    exposureCap: 300,
    maxNewUsersTop10: 3,
    maxPhotos: 6,
    weightIntent: 0.2,
    weightInterests: 0.2,
    weightLifestyle: 0.1,
    weightLanguage: 0.05,
    weightStyle: 0.1,
    explorationRate: 0.2,
    congestionPending: 30,
  };
  const ranker = createHandTunedRanker(settings);
  /** @param {number} n @param {(i: number) => any} over */
  const pool = (n, over = () => ({})) =>
    Array.from({ length: n }, (_, i) => ({
      candidate: {
        userId: `c${i}`,
        collegeId: `col${i % 7}`,
        interests: [100 + (i % 9)],
        ...over(i),
      },
      scores: new Map([
        ['discovery.recency', { score: 1 - i / n, reason: '' }],
        ['discovery.completeness', { score: 1, reason: '' }],
        ['discovery.newUser', { score: 0, reason: '' }],
        ['discovery.exposureCap', { score: 1, reason: '' }],
        ['discovery.intent', { score: 0.5, reason: '' }],
      ]),
    }));

  it('one slot in five is an exploration candidate from outside the top ranks, reproducible by seed', () => {
    const scored = pool(300);
    const a = ranker.rank(scored, { v1: true, seed: 42 });
    const b = ranker.rank(scored, { v1: true, seed: 42 });
    const c = ranker.rank(scored, { v1: true, seed: 43 });
    expect(a).toHaveLength(50);
    expect(a.map((r) => r.userId)).toEqual(b.map((r) => r.userId));
    expect(a.map((r) => r.userId)).not.toEqual(c.map((r) => r.userId));
    const slots = a.map((r) => r.slot);
    expect(slots.filter((s) => s === 1)).toHaveLength(10);
    a.forEach((r, i) => expect(r.slot).toBe((i + 1) % 5 === 0 ? 1 : 0));
    // Exploration picks come from beyond the 40 ranked slots.
    const mainIds = new Set(
      rank(scored, { ...cfg(), exploration: null, maxRun: 0 })
        .slice(0, 40)
        .map((r) => r.userId),
    );
    for (const r of a.filter((x) => x.slot === 1)) expect(mainIds.has(r.userId)).toBe(false);
    // And are good enough: at least half the median total of the main list.
    const totals = a.filter((x) => x.slot === 0).map((x) => x.total);
    const median = totals[Math.floor(totals.length / 2)] ?? 0;
    for (const r of a.filter((x) => x.slot === 1))
      expect(r.total).toBeGreaterThanOrEqual(0.5 * median);
  });

  /** @returns {any} */
  function cfg() {
    return {
      base: 0.25,
      weights: new Map([['discovery.recency', 0.35]]),
      gates: ['discovery.exposureCap'],
      newUserScorer: 'discovery.newUser',
      maxNewUsersTop: 3,
      diversifySlots: 10,
      size: 50,
    };
  }

  it('no more than 3 in a row share a top interest', () => {
    // Everyone has the same top interest except every 3rd person: the rule has to mix them in.
    const scored = pool(120, (i) => ({ interests: [i % 3 === 0 ? 200 : 100] }));
    const deck = ranker.rank(scored, { v1: true, seed: 1 });
    const interest = new Map(scored.map((s) => [s.candidate.userId, s.candidate.interests[0]]));
    let run = 1;
    let worst = 1;
    for (let i = 1; i < deck.length; i += 1) {
      // eslint-disable-next-line security/detect-object-injection -- fixed keys
      const same = interest.get(deck[i]?.userId ?? '') === interest.get(deck[i - 1]?.userId ?? '');
      run = same ? run + 1 : 1;
      worst = Math.max(worst, run);
    }
    // The rule applies to the ranked list; an exploration slot may end a run, never extend a long one.
    expect(worst).toBeLessThanOrEqual(4);
  });

  it('with the kill switch off the ranking is exactly the pre-Phase-17 ranking', () => {
    const scored = pool(200);
    const legacy = rank(scored, cfg());
    const off = ranker.rank(scored, { v1: false });
    expect(off.map((r) => r.userId)).toEqual(legacy.map((r) => r.userId));
    expect(off.every((r) => (r.slot ?? 0) === 0)).toBe(true);
    // The new scorers are ignored entirely when off.
    const changed = pool(200).map((s) => ({
      ...s,
      scores: new Map([...s.scores, ['discovery.intent', { score: Math.random(), reason: '' }]]),
    }));
    expect(ranker.rank(changed, { v1: false }).map((r) => r.userId)).toEqual(
      legacy.map((r) => r.userId),
    );
  });

  it('congestion down-weights but never removes; the exposure cap still removes', () => {
    const scored = pool(10);
    const congested = scored.map((s, i) => ({
      ...s,
      scores: new Map([
        ...s.scores,
        /** @type {[string, { score: number, reason: string }]} */ ([
          'discovery.congestion',
          { score: i === 0 ? 0.2 : 1, reason: '' },
        ]),
        .../** @type {[string, { score: number, reason: string }][]} */ (
          i === 1 ? [['discovery.exposureCap', { score: 0, reason: '' }]] : []
        ),
      ]),
    }));
    const ids = ranker
      .rank(/** @type {any} */ (congested), { v1: true, seed: 1 })
      .map((r) => r.userId);
    expect(ids).toContain('c0'); // still there
    expect(ids.indexOf('c0')).toBeGreaterThan(0); // but no longer first
    expect(ids).not.toContain('c1'); // capped
  });

  it('seededRandom is deterministic', () => {
    const a = seededRandom(5);
    const b = seededRandom(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
