// @ts-check
import {
  COURSE_IDS,
  DEALBREAKER_FIELDS,
  DIET,
  DRINKING,
  INTEREST_GROUPS,
  LANGUAGE_IDS,
  LOOKING_FOR,
  PROMPT_IDS,
  RELATIONSHIP_STYLES,
  SMOKING,
  STATE_CODES,
  STYLE_VISIBILITY,
  WORKOUT,
} from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { catalogLabel, enumLabel } from '../src/index.js';

describe('catalog labels (Phase 16)', () => {
  it('every catalog id has an English label', () => {
    for (const g of INTEREST_GROUPS) {
      expect(catalogLabel('interestGroup', g.key)).toBeTruthy();
      for (const i of g.interests) expect(catalogLabel('interest', i.id)).toBeTruthy();
    }
    for (const id of PROMPT_IDS) expect(catalogLabel('prompt', id)).toBeTruthy();
    for (const id of COURSE_IDS) expect(catalogLabel('course', id)).toBeTruthy();
    for (const id of LANGUAGE_IDS) expect(catalogLabel('language', id)).toBeTruthy();
    for (const code of STATE_CODES) expect(catalogLabel('state', code)).toBeTruthy();
  });

  it('every short enum value has English and Hindi (D2)', () => {
    const kinds = /** @type {const} */ ([
      ['lookingFor', LOOKING_FOR],
      ['relationshipStyle', RELATIONSHIP_STYLES],
      ['drinking', DRINKING],
      ['smoking', SMOKING],
      ['workout', WORKOUT],
      ['diet', DIET],
      ['styleVisibility', STYLE_VISIBILITY],
      ['dealbreakerFields', DEALBREAKER_FIELDS],
    ]);
    for (const [kind, values] of kinds) {
      for (const v of values) {
        expect(enumLabel(kind, v, 'en')).toBeTruthy();
        expect(enumLabel(kind, v, 'hi')).toMatch(/[ऀ-ॿ]/);
      }
    }
  });

  it('an unknown id throws, so a new catalog entry cannot ship without a label', () => {
    expect(() => catalogLabel('interest', 9999)).toThrow(/missing label/);
  });
});
