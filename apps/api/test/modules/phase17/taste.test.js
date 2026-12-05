// @ts-check
import { describe, expect, it } from 'vitest';
import {
  SUMMARY_SIZE,
  featuresOf,
  likeChance,
  likeWeight,
  relevanceOf,
  summarise,
  tasteInWords,
  tasteOf,
} from '../../../src/modules/discovery/domain/taste.js';
import { rank } from '../../../src/modules/discovery/domain/ranking.js';
import { createHandTunedRanker } from '../../../src/modules/discovery/adapters/ranker/hand-tuned.js';

describe('taste (Phase 17, Stage 2, pure)', () => {
  it('features are interests, what they look for, lifestyle answers, diet group and course', () => {
    expect(
      featuresOf({
        interests: [101, 201],
        lookingFor: 'long_term',
        drinking: 'never',
        smoking: 'prefer_not',
        workout: 'often',
        diet: 'jain',
        course: 7,
      }),
    ).toEqual([
      'i:101',
      'i:201',
      'lf:long_term',
      'ls:drinking:never',
      'ls:workout:often',
      'dg:vegetarian_group',
      'c:7',
    ]);
    expect(featuresOf({ diet: 'prefer_not' })).toEqual([]);
    expect(featuresOf({ diet: 'non_vegetarian' })).toEqual(['dg:non_vegetarian']);
  });

  it('a like counts in full under the threshold and falls to nothing at a like rate of 1', () => {
    expect(likeWeight(0.5, 100, 0.8)).toBe(100);
    expect(likeWeight(0.8, 100, 0.8)).toBe(100);
    expect(likeWeight(0.9, 100, 0.8)).toBe(50);
    expect(likeWeight(1, 100, 0.8)).toBe(0);
    expect(likeWeight(1, 19, 0.8)).toBe(100); // too few swipes to judge
  });

  it('taste is the smoothed rate for the feature minus the overall rate', () => {
    expect(tasteOf(0, 0, 0.5)).toBeCloseTo(0, 6); // no data: (0+1)/(0+2) − 0.5
    expect(tasteOf(10, 1000, 0.3)).toBeCloseTo(11 / 12 - 0.3, 6);
    expect(tasteOf(10, 0, 0.3)).toBeLessThan(0);
  });

  it('a summary has at most 32 features, the strongest first, and needs a few impressions', () => {
    const counters = new Map([
      ['_', { shown: 100, liked: 3000 }],
      ['#', { shown: 60, liked: 0 }],
      ['i:1', { shown: 2, liked: 200 }], // too few impressions
    ]);
    for (let i = 0; i < 50; i += 1) counters.set(`i:${100 + i}`, { shown: 10, liked: i * 20 });
    const summary = summarise(counters);
    expect(summary.n).toBe(60);
    expect(summary.o).toBeCloseTo(0.3, 3);
    const keys = Object.keys(summary.w);
    expect(keys.length).toBeLessThanOrEqual(SUMMARY_SIZE);
    expect(keys).not.toContain('i:1');
    const sizes = Object.values(summary.w).map(Math.abs);
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
    expect(JSON.stringify(summary).length).toBeLessThan(900);
  });

  it('the chance of a like is the overall rate plus the average taste, kept in 0..1', () => {
    const s = { n: 50, o: 0.4, w: { 'i:1': 0.3, 'i:2': -0.1 } };
    expect(likeChance(s, ['i:1', 'i:2'])).toBeCloseTo(0.5, 6);
    expect(likeChance(s, ['i:9'])).toBeCloseTo(0.4, 6);
    expect(likeChance(s, [])).toBeCloseTo(0.4, 6);
    expect(likeChance({ n: 1, o: 0.9, w: { a: 0.9 } }, ['a'])).toBe(1);
    expect(likeChance({ n: 1, o: 0.1, w: { a: -0.9 } }, ['a'])).toBe(0);
  });

  it('relevance is the geometric mean of both directions, and only with enough swipes on both sides', () => {
    const viewer = { n: 40, o: 0.4, w: { 'i:1': 0.2 } };
    const candidate = { n: 40, o: 0.3, w: { 'i:2': 0.1 } };
    const found = relevanceOf({
      viewer,
      candidate,
      viewerFeatures: ['i:2'],
      candidateFeatures: ['i:1'],
      minSwipes: 30,
    });
    expect(found?.taste).toBeCloseTo(0.6, 6);
    expect(found?.reciprocity).toBeCloseTo(0.4, 6);
    expect(found?.relevance).toBeCloseTo(Math.sqrt(0.24), 6);
    const args = { viewerFeatures: ['i:2'], candidateFeatures: ['i:1'], minSwipes: 30 };
    expect(relevanceOf({ viewer: { ...viewer, n: 29 }, candidate, ...args })).toBeNull();
    expect(relevanceOf({ viewer, candidate: { ...candidate, n: 29 }, ...args })).toBeNull();
    expect(relevanceOf({ viewer, candidate: null, ...args })).toBeNull();
    expect(relevanceOf({ viewer: null, candidate, ...args })).toBeNull();
  });

  it('plain words name features and carry no numbers', () => {
    const words = tasteInWords(
      { n: 40, o: 0.4, w: { 'i:1': 0.2, 'i:2': -0.3, 'x:9': 0.4 } },
      (f) => (f === 'x:9' ? null : `thing ${f.slice(2)}`),
    );
    expect(words).toEqual({
      swipes: 40,
      likesMoreThanUsual: ['thing 1'],
      likesLessThanUsual: ['thing 2'],
    });
    expect(tasteInWords(null, () => 'x').swipes).toBe(0);
  });
});

describe('ranking with learned relevance (Phase 17, Stage 2)', () => {
  const entry = (
    /** @type {string} */ id,
    /** @type {number} */ profile,
    /** @type {number} */ learned,
    applies = true,
  ) => ({
    candidate: { userId: id },
    scores: new Map([
      ['discovery.interests', { score: profile, reason: '' }],
      ['discovery.relevance', { score: learned, reason: '', applies }],
    ]),
  });
  const config = {
    base: 0,
    weights: new Map([
      ['discovery.interests', 1],
      ['discovery.relevance', 1],
    ]),
    gates: [],
    newUserScorer: 'discovery.newUser',
    maxNewUsersTop: 3,
    diversifySlots: 10,
    size: 10,
    replaces: { id: 'discovery.relevance', ids: ['discovery.interests'] },
  };

  it('relevance takes the place of the profile scorers when it applies', () => {
    const out = rank([entry('a', 0.9, 0.1), entry('b', 0.1, 0.8)], config);
    expect(out.map((r) => r.userId)).toEqual(['b', 'a']);
    expect(out[0]?.total).toBeCloseTo(0.8, 6); // the profile score is not added on top
  });

  it('where it does not apply the profile scores stay, and the n/a scorer adds nothing', () => {
    const out = rank([entry('a', 0.9, 0, false), entry('b', 0.1, 0.8)], config);
    expect(out.find((r) => r.userId === 'a')?.total).toBeCloseTo(0.9, 6);
    expect(out.find((r) => r.userId === 'a')?.reasons.some((r) => r.includes('relevance'))).toBe(
      false,
    );
  });

  it('with recs.ranking.v1 off the ranker never reads relevance', () => {
    const ranker = createHandTunedRanker({
      weightBase: 0.25,
      weightRecency: 0.35,
      weightCompleteness: 0.15,
      weightNewUser: 0.25,
      recencyHalfLifeHours: 72,
      newUserDays: 7,
      exposureCap: 300,
      maxNewUsersTop10: 3,
      maxPhotos: 6,
      weightRelevance: 5,
    });
    const scored = [
      {
        candidate: { userId: 'a' },
        scores: new Map([
          ['discovery.recency', { score: 0.5, reason: '' }],
          ['discovery.relevance', { score: 1, reason: '', applies: true }],
        ]),
      },
    ];
    const [r] = ranker.rank(scored, { v1: false });
    expect(r?.reasons.join()).not.toContain('relevance');
  });
});
