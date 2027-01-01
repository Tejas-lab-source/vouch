// @ts-check
import { describe, expect, it } from 'vitest';
import {
  firstBlockingStep,
  mainPhotoProblem,
  nextOnboardingStep,
  onboardingMissing,
  photosChecking,
  photosStepDone,
} from '../src/onboarding/index.js';

/** @param {Array<{ status: 'pending' | 'approved' | 'rejected', faces?: number | null }>} photos */
const profileWith = (photos, missing = ['photos']) =>
  /** @type {any} */ ({
    photos: photos.map((p, i) => ({ id: `p${i}`, position: i, urls: null, ...p })),
    missing,
    missingRequirements: missing,
    onboarding: { step: 12, completedAt: null },
    name: 'A',
    gender: 0,
    interestedIn: [1],
    lookingFor: 'long_term',
  });

describe('Phase 33 Stage 2: photos do not block setup', () => {
  it('with the flag off, two approved photos are still needed (today)', () => {
    const p = profileWith([{ status: 'pending' }, { status: 'pending' }]);
    expect(photosStepDone(p, false)).toBe(false);
    expect(firstBlockingStep(p, false)).toBe(5);
    expect(nextOnboardingStep(p, false)).toBe('photos');
  });

  it('with onboarding.simple.v1, photos being checked count', () => {
    const p = profileWith([{ status: 'pending' }, { status: 'approved' }]);
    expect(photosStepDone(p, true)).toBe(true);
    expect(onboardingMissing(p, true)).toEqual([]);
    expect(nextOnboardingStep(p, true)).toBe('summary');
    expect(photosChecking(p)).toBe(1);
  });

  it('rejected photos never count', () => {
    const p = profileWith([{ status: 'rejected' }, { status: 'approved' }]);
    expect(photosStepDone(p, true)).toBe(false);
    expect(onboardingMissing(p, true)).toEqual(['photos']);
  });

  it('the main photo face tip: none, many, or nothing (uncounted or exactly one)', () => {
    expect(mainPhotoProblem(profileWith([{ status: 'approved', faces: 0 }]))).toBe('none');
    expect(mainPhotoProblem(profileWith([{ status: 'approved', faces: 3 }]))).toBe('many');
    expect(mainPhotoProblem(profileWith([{ status: 'approved', faces: 1 }]))).toBeNull();
    expect(mainPhotoProblem(profileWith([{ status: 'approved', faces: null }]))).toBeNull();
    expect(mainPhotoProblem(profileWith([{ status: 'pending' }]))).toBeNull();
    // A tip only: it never blocks the step.
    const p = profileWith([{ status: 'approved', faces: 0 }, { status: 'approved' }]);
    expect(photosStepDone(p, true)).toBe(true);
  });
});
