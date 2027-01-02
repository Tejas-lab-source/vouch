// @ts-check
import { describe, expect, it } from 'vitest';
import {
  nextOnboardingStep,
  onboardingMissing,
  relaxedProfile,
  SIMPLE_STEPS,
} from '../src/onboarding/index.js';
import { shouldNudgeBio } from '../src/simple/bio-nudge.js';

/** @param {Record<string, any>} over */
const profile = (over = {}) =>
  /** @type {any} */ ({
    photos: [
      { id: 'a', position: 0, status: 'pending', urls: null },
      { id: 'b', position: 1, status: 'approved', urls: null },
    ],
    missing: [],
    missingRequirements: [],
    onboarding: { step: 1, completedAt: null },
    name: 'A',
    gender: 0,
    interestedIn: [1],
    lookingFor: 'long_term',
    ...over,
  });

describe('Phase 33 Stage 3: four-step profile', () => {
  it('has four steps and a finish screen', () => {
    expect(SIMPLE_STEPS).toEqual(['basics', 'match', 'photos', 'interests', 'summary']);
  });

  it('bio and prompts never block the simple flow, but do with the flag off', () => {
    const p = profile({
      missingRequirements: ['bio', 'prompts'],
      onboarding: { step: 7, completedAt: null },
    });
    expect(onboardingMissing(p, true)).toEqual([]);
    expect(onboardingMissing(p, false)).toEqual(['bio', 'prompts']);
    expect(nextOnboardingStep(p, true)).toBe('interests');
    expect(nextOnboardingStep(p, false)).toBe('bio');
  });

  it('maps a saved long-flow position onto the next simple step, never past a gap', () => {
    expect(nextOnboardingStep(profile({ onboarding: { step: 3, completedAt: null } }), true)).toBe(
      'photos',
    );
    expect(nextOnboardingStep(profile({ onboarding: { step: 9, completedAt: null } }), true)).toBe(
      'summary',
    );
    const noLookingFor = profile({
      missing: [],
      missingRequirements: ['lookingFor'],
      onboarding: { step: 7, completedAt: null },
    });
    expect(nextOnboardingStep(noLookingFor, true)).toBe('match');
  });

  it('an older account that only lacks a bio needs nothing more with the simple rules', () => {
    const old = profile({
      missingRequirements: ['bio'],
      onboarding: { step: 0, completedAt: null },
    });
    expect(nextOnboardingStep(old, true)).toBe('upgrade');
    expect(relaxedProfile(old, true).missingRequirements).toEqual([]);
    expect(relaxedProfile(old, false).missingRequirements).toEqual(['bio']);
  });

  it('the bio nudge shows only after a match, with an empty bio, the flag on and not dismissed', () => {
    expect(shouldNudgeBio(true, { simple: true, bio: '' })).toBe(true);
    expect(shouldNudgeBio(false, { simple: true, bio: '' })).toBe(false);
    expect(shouldNudgeBio(true, { simple: false, bio: '' })).toBe(false);
    expect(shouldNudgeBio(true, { simple: true, bio: 'Hi there' })).toBe(false);
    expect(shouldNudgeBio(true, { simple: true, bio: null, dismissed: true })).toBe(false);
  });
});
