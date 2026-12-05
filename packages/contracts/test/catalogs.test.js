// @ts-check
import { describe, expect, it } from 'vitest';
import {
  ALL_INTEREST_IDS,
  DEALBREAKER_FIELDS,
  DIET,
  dietGroup,
  INTEREST_GROUPS,
  PICKABLE_INTEREST_IDS,
  ProfileCatalog,
  profileCatalogDocument,
} from '../src/index.js';

describe('profile catalogs (Phase 16)', () => {
  it('D3: diet is compared by group only; prefer_not never matches or excludes', () => {
    for (const d of ['vegetarian', 'eggetarian', 'vegan', 'jain']) {
      expect(dietGroup(d)).toBe('vegetarian_group');
    }
    expect(dietGroup('non_vegetarian')).toBe('non_vegetarian');
    expect(dietGroup('prefer_not')).toBeNull();
    expect(dietGroup(null)).toBeNull();
    // Every stored value maps to a group or to nothing; no exact value is its own group.
    expect(new Set(DIET.map(dietGroup))).toEqual(
      new Set(['vegetarian_group', 'non_vegetarian', null]),
    );
  });

  it('D3: languages and home state can never be dealbreakers', () => {
    expect([...DEALBREAKER_FIELDS].sort()).toEqual([
      'diet',
      'looking_for',
      'relationship_style',
      'smoking',
    ]);
    expect(DEALBREAKER_FIELDS).not.toContain('languages');
    expect(DEALBREAKER_FIELDS).not.toContain('home_state');
  });

  it('D7: interest group 11 holds the four pet and everyday interests; ids are unique', () => {
    const group = INTEREST_GROUPS.find((g) => g.id === 11);
    expect(group?.interests.map((i) => i.id)).toEqual([1101, 1102, 1103, 1104]);
    const all = INTEREST_GROUPS.flatMap((g) => g.interests.map((i) => i.id));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(104);
    expect(PICKABLE_INTEREST_IDS.size).toBe(ALL_INTEREST_IDS.size);
  });

  it('the served catalog document matches its schema', () => {
    expect(() => ProfileCatalog.parse(profileCatalogDocument())).not.toThrow();
  });
});
