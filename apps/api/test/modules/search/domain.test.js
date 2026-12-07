// @ts-check
/* eslint-disable security/detect-object-injection -- fixed test tables, not user input */
import { SEARCH_LIMITS as CONTRACT_LIMITS } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { createSearchCrypto } from '../../../src/modules/search/adapters/crypto.js';
import { letterCount, normaliseName } from '../../../src/modules/search/domain/name.js';
import {
  canonicalOf,
  filterCount,
  otherFilterCount,
  parseQuery,
  SEARCH_LIMITS,
} from '../../../src/modules/search/domain/query.js';

describe('search domain: the limits match the contracts', () => {
  it('has the same numbers (the domain imports nothing)', () => {
    expect(SEARCH_LIMITS.nameMinLetters).toBe(CONTRACT_LIMITS.nameMinLetters);
    expect(SEARCH_LIMITS.minOtherFilters).toBe(CONTRACT_LIMITS.minOtherFilters);
    expect(SEARCH_LIMITS.interestsMax).toBe(CONTRACT_LIMITS.interestsMax);
  });
});

describe('search domain: name keys (fuzzy and transliteration)', () => {
  /** @param {string} a @param {string} b */
  const same = (a, b) => expect(normaliseName(a)).toBe(normaliseName(b));
  /** Within one edit: the database's fuzzy match (levenshtein) accepts these. @param {string} a @param {string} b */
  const close = (a, b) => {
    const x = normaliseName(a);
    const y = normaliseName(b);
    const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
    for (let j = 0; j <= y.length; j += 1) d[0][j] = j;
    for (let i = 1; i <= x.length; i += 1)
      for (let j = 1; j <= y.length; j += 1)
        d[i][j] = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,
          d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1),
        );
    expect(d[x.length][y.length]).toBeLessThanOrEqual(1);
  };

  it('takes the first name only, lower case, without accents', () => {
    expect(normaliseName('  Zoë Kulkarni ')).toBe('zoe');
    expect(normaliseName('ÁNJALI')).toBe('anjali');
  });
  it('collapses repeated letters', () => {
    same('Sneha', 'Snehaa');
    same('Anna', 'Ana');
    close('Meera', 'Meeera');
  });
  it('meets common transliteration variants', () => {
    close('Sneha', 'Sneeha');
    same('Priya', 'Preeya');
    same('Rohit', 'Rohith');
    same('Shreya', 'Sreya');
    same('Vikram', 'Wikram');
    same('Deepak', 'Dipak');
    same('Bhavna', 'Bavna');
    same('Khushi', 'Kushi');
    same('Pooja', 'Puja');
    same('Gaurav', 'Gaurav');
  });
  it('keeps different names apart', () => {
    expect(normaliseName('Aman')).not.toBe(normaliseName('Anam'));
    expect(normaliseName('Riya')).not.toBe(normaliseName('Rita'));
  });
  it('gives an empty key for text with no Latin letters', () => {
    expect(normaliseName('12345')).toBe('');
    expect(normaliseName('')).toBe('');
  });
  it('counts letters in any script', () => {
    expect(letterCount('Ab')).toBe(2);
    expect(letterCount('ए बी')).toBe(2);
    expect(letterCount('a1-b_')).toBe(2);
  });
});

describe('search domain: the query rules', () => {
  it('needs a name of at least 3 letters, or at least 2 other filters', () => {
    expect(parseQuery({})).toBeNull();
    expect(parseQuery({ name: 'Ab' })).toBeNull();
    expect(parseQuery({ name: '  a b ' })).toBeNull();
    expect(parseQuery({ name: 'Abc' })?.nameKey).toBe('abc');
    expect(parseQuery({ course: 3 })).toBeNull();
    expect(parseQuery({ course: 3, homeState: 'IN-MH' })).not.toBeNull();
    expect(
      parseQuery({ collegeId: '0196b2a0-0000-7000-8000-00000000c0de', gradYear: 2027 }),
    ).not.toBeNull();
  });
  it('counts the age bounds as one filter', () => {
    expect(parseQuery({ ageMin: 20, ageMax: 25 })).toBeNull();
    expect(parseQuery({ ageMin: 20, ageMax: 25, course: 3 })).not.toBeNull();
    expect(
      otherFilterCount(/** @type {any} */ (parseQuery({ ageMin: 20, ageMax: 25, course: 3 }))),
    ).toBe(2);
  });
  it('rejects an impossible age range', () => {
    expect(parseQuery({ ageMin: 25, ageMax: 20, course: 3 })).toBeNull();
    expect(parseQuery({ ageMin: 10, course: 3, homeState: 'IN-MH' })).toBeNull();
  });
  it('a name alone is enough, and filters with it only add to the score', () => {
    const q = /** @type {any} */ (parseQuery({ name: 'Meera', course: 3 }));
    expect(filterCount(q)).toBe(2);
  });
  it('limits interests and removes duplicates', () => {
    const q = /** @type {any} */ (parseQuery({ course: 3, interests: '1,2,2,3,4,5,6,7' }));
    expect(q.interests).toEqual([1, 2, 3, 4, 5]);
  });
  it('the canonical form ignores case, accents and variants of the same name', () => {
    const a = /** @type {any} */ (parseQuery({ name: 'Sneha' }));
    const b = /** @type {any} */ (parseQuery({ name: ' SNEHA ' }));
    expect(canonicalOf(a)).toBe(canonicalOf(b));
  });
});

describe('search crypto: tie-break and activity features', () => {
  const crypto = createSearchCrypto(
    'rank-secret-0123456789abcdef0123456789',
    'log-secret-0123456789abcdef0123456789',
  );
  it('is stable for one searcher, one target and one day', () => {
    expect(crypto.order('v', 't', '2026-12-07')).toBe(crypto.order('v', 't', '2026-12-07'));
  });
  it('changes with the day, the searcher and the target', () => {
    const base = crypto.order('v', 't', '2026-12-07');
    expect(crypto.order('v', 't', '2026-12-08')).not.toBe(base);
    expect(crypto.order('w', 't', '2026-12-07')).not.toBe(base);
    expect(crypto.order('v', 'u', '2026-12-07')).not.toBe(base);
  });
  it('is not alphabetical and not by id (the order of a list shuffles by key)', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    const sorted = [...ids].sort((x, y) => crypto.order('v', x, 'd') - crypto.order('v', y, 'd'));
    expect(sorted).not.toEqual(ids);
    expect(sorted).not.toEqual([...ids].reverse());
  });
  it('different searchers see different orders for the same people', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
    const by = (/** @type {string} */ v) =>
      [...ids].sort((x, y) => crypto.order(v, x, 'd') - crypto.order(v, y, 'd')).join();
    expect(by('v1')).not.toBe(by('v2'));
  });
  it('the shape hash is keyed: the same filters hash the same, other secrets differ', () => {
    const other = createSearchCrypto(
      'rank-secret-0123456789abcdef0123456789',
      'another-log-secret-0123456789abcdef',
    );
    expect(crypto.shape('n:abc').equals(crypto.shape('n:abc'))).toBe(true);
    expect(crypto.shape('n:abc').equals(other.shape('n:abc'))).toBe(false);
    expect(crypto.shape('n:abc').toString('utf8')).not.toContain('abc');
  });
  it('is not ready without both secrets', () => {
    expect(createSearchCrypto(undefined, 'x').ready).toBe(false);
    expect(createSearchCrypto('x', undefined).ready).toBe(false);
    expect(crypto.ready).toBe(true);
  });
});
