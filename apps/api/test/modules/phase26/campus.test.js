// @ts-check
import { describe, expect, it } from 'vitest';
import { campusSlug } from '../../../scripts/college-add.js';
import { makeCampus } from '../../../src/modules/identity/application/campus.js';
import {
  campusLabel,
  mayChooseCampus,
  resolveCampus,
} from '../../../src/modules/identity/domain/campus.js';

const A = { id: 'a', name: 'Sector 62', slug: 'sector-62' };
const B = { id: 'b', name: 'Sector 128', slug: 'sector-128' };

describe('campus rules (Phase 26A)', () => {
  it('one campus: that campus, no picker', () => {
    expect(resolveCampus({ campusId: null, campuses: [A] })).toEqual({
      campus: A,
      needsCampus: false,
    });
  });
  it('several campuses and none chosen: the picker', () => {
    expect(resolveCampus({ campusId: null, campuses: [A, B] })).toEqual({
      campus: null,
      needsCampus: true,
    });
    expect(mayChooseCampus({ campusId: null, campuses: [A, B] })).toBe(true);
  });
  it('a stored campus wins and locks the picker', () => {
    expect(resolveCampus({ campusId: 'b', campuses: [A, B] })).toEqual({
      campus: B,
      needsCampus: false,
    });
    expect(mayChooseCampus({ campusId: 'b', campuses: [A, B] })).toBe(false);
  });
  it('a stored campus that no longer exists asks again', () => {
    expect(resolveCampus({ campusId: 'gone', campuses: [A, B] }).needsCampus).toBe(true);
  });
  it('no campuses at all: nothing to pick', () => {
    expect(resolveCampus({ campusId: null, campuses: [] })).toEqual({
      campus: null,
      needsCampus: false,
    });
  });
  it('labels: short name, plus the campus only when there are several', () => {
    const college = { name: 'Jaypee Institute', shortName: 'JIIT' };
    expect(campusLabel({ college, campus: A, campusCount: 2 })).toBe('JIIT · Sector 62');
    expect(campusLabel({ college, campus: A, campusCount: 1 })).toBe('JIIT');
    expect(
      campusLabel({
        college: { name: 'Northfield', shortName: null },
        campus: null,
        campusCount: 2,
      }),
    ).toBe('Northfield');
  });
  it('campus slugs', () => {
    expect(campusSlug('Sector 62')).toBe('sector-62');
    expect(campusSlug('  North / South  ')).toBe('north-south');
    expect(() => campusSlug('—')).toThrow();
  });

  it('every campus use case is off while college_hub.v1 is off', async () => {
    /** @type {any} */
    const deps = {
      useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
      read: async (/** @type {any} */ fn) =>
        fn({ users: { findById: async () => ({ id: 'u', collegeId: 'c' }) } }),
      collegeHubOn: async () => false,
    };
    const campus = makeCampus(deps);
    /** @type {any} */
    const ctx = { actor: { userId: 'u' } };
    for (const run of [
      () => campus.getMyCampus({}, ctx),
      () => campus.setMyCampus({ campusId: 'a' }, ctx),
      () => campus.requestCampusChange({ campusId: 'a' }, ctx),
      () => campus.cancelCampusChange({}, ctx),
    ]) {
      await expect(run()).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    }
  });
});
