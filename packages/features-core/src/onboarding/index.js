// @ts-check
import { completeOnboarding, keys, saveOnboardingStep } from '@vouch/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { noAnalytics } from '../analytics/index.js';
import { needsProfileUpgrade, useMyProfile } from '../profile/index.js';
import { useFlags, useServices } from '../react.jsx';

/**
 * Onboarding after sign-in (Phase 16, ADR 0053): twelve screens, in this order. The position
 * is saved on the server (`PUT /v1/me/onboarding/step`), so a new device resumes where the
 * person left off. A screen's server number is its index plus one. Birth date and consent are
 * taken at sign-up, before any data is stored.
 */
export const ONBOARDING_STEPS = Object.freeze([
  'basics',
  'interestedIn',
  'ageRange',
  'lookingFor',
  'photos',
  'bio',
  'interests',
  'prompts',
  'lifestyle',
  'relationshipStyle',
  'dealbreakers',
  'summary',
]);
/** The server number of the last screen. */
export const ONBOARDING_DONE = ONBOARDING_STEPS.length;
/** Screens a person may skip. Everything else must be filled in to go on. */
export const OPTIONAL_STEPS = Object.freeze(['lifestyle', 'relationshipStyle', 'dealbreakers']);
/** At least this many approved photos before onboarding can finish. */
export const MIN_PHOTOS = 2;

/**
 * Phase 33 (`onboarding.simple.v1`): four steps and the finish screen. Each keeps the server
 * number of the screen it replaces, so the saved position means the same on both flows:
 * 1 name and gender, 2 who to meet and what you are looking for (one screen), 5 two photos,
 * 7 three interests, 12 finish (the privacy choice, one tap). The age range keeps its default
 * (changeable in settings); bio, prompts and the rest move to Edit profile and stay optional.
 */
export const SIMPLE_STEPS = Object.freeze(['basics', 'match', 'photos', 'interests', 'summary']);
/** Server number of each simple step. */
export const SIMPLE_STEP_NUMBER = new Map([
  ['basics', 1],
  ['match', 2],
  ['photos', 5],
  ['interests', 7],
  ['summary', 12],
]);
/** Phase 33: requirements the simple rules do not have (optional, in Edit profile). */
const SIMPLE_OPTIONAL = new Set(['bio', 'prompts']);

/** The first screen (1-based) each missing requirement blocks. Mirrors the server. */
const STEP_OF_REQUIREMENT = new Map([
  ['name', 1],
  ['gender', 1],
  ['interestedIn', 2],
  ['lookingFor', 4],
  ['photos', 5],
  ['bio', 6],
  ['interests', 7],
  ['prompts', 8],
  // Phase 20: the visibility choice is part of the last screen.
  ['privacy', 12],
]);
/** Phase 33: "looking for" shares the second screen in the simple flow (the server agrees). */
const SIMPLE_STEP_OF_REQUIREMENT = new Map([...STEP_OF_REQUIREMENT, ['lookingFor', 2]]);

/**
 * @typedef {(typeof ONBOARDING_STEPS)[number] | 'match' | 'upgrade' | 'done'} OnboardingStep
 * @typedef {object} Prefs  Small, non-personal key-value storage that survives restarts.
 * @property {(key: string) => Promise<string | null>} get
 * @property {(key: string, value: string) => Promise<void>} set
 */

/** @returns {Prefs} */
export function memoryPrefs() {
  /** @type {Map<string, string>} */
  const values = new Map();
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => void values.set(key, value),
  };
}

/**
 * Phase 33 (Stage 2): the main photo's face problem, when the automatic check counted faces:
 * `none` (no face found) or `many` (more than one person). Null when fine or not counted.
 * @param {import('../profile/index.js').OwnProfile} profile
 * @returns {'none' | 'many' | null}
 */
export function mainPhotoProblem(profile) {
  const live = (profile.photos ?? []).filter((p) => p.status !== 'rejected');
  const main = live.toSorted((a, b) => a.position - b.position)[0];
  const faces = main?.status === 'approved' ? (main.faces ?? null) : null;
  if (faces === null || faces === 1) return null;
  return faces === 0 ? 'none' : 'many';
}

/**
 * Phase 33: photos that are uploaded and still being checked. @param {import('../profile/index.js').OwnProfile} profile
 */
export const photosChecking = (profile) =>
  (profile.photos ?? []).filter((p) => p.status === 'pending').length;

/**
 * Phase 33 (`onboarding.simple.v1`): with the simple flow, photos being checked count towards
 * the two needed to FINISH setup (the server agrees). `mainPhotoProblem` is a tip only: the
 * privacy notice promises photos do not have to show a face. Without it: two approved photos.
 * @param {import('../profile/index.js').OwnProfile} profile
 * @param {boolean} [simple]
 */
export function photosStepDone(profile, simple = false) {
  if (!simple) return !missingOf(profile).includes('photos');
  const live = (profile.photos ?? []).filter((p) => p.status !== 'rejected').length;
  return live >= MIN_PHOTOS;
}

/**
 * The requirements that still block finishing onboarding (see `photosStepDone`).
 * @param {import('../profile/index.js').OwnProfile} profile
 * @param {boolean} [simple]
 */
export function onboardingMissing(profile, simple = false) {
  const missing = missingOf(profile).filter(
    (m) => m !== 'photos' && !(simple && SIMPLE_OPTIONAL.has(m)),
  );
  return photosStepDone(profile, simple) ? missing : [...missing, 'photos'];
}

/**
 * Phase 33: the profile as the simple rules see it (bio and prompts not required), for the
 * "complete your profile" editors and their button. Unchanged without `simple`.
 * @param {import('../profile/index.js').OwnProfile} profile
 * @param {boolean} simple
 * @returns {import('../profile/index.js').OwnProfile}
 */
export function relaxedProfile(profile, simple) {
  if (!simple || !profile.missingRequirements) return profile;
  return {
    ...profile,
    missingRequirements: profile.missingRequirements.filter((m) => !SIMPLE_OPTIONAL.has(m)),
  };
}

/** The requirements still missing, from the full list when the server sends it. @param {import('../profile/index.js').OwnProfile} profile */
function missingOf(profile) {
  return /** @type {string[]} */ (profile.missingRequirements ?? profile.missing);
}

/**
 * The first screen (1-based) that cannot be passed yet, or the last one.
 * @param {import('../profile/index.js').OwnProfile} profile
 * @param {boolean} [simple]  Phase 33: `onboarding.simple.v1`.
 */
export function firstBlockingStep(profile, simple = false) {
  const stepOf = simple ? SIMPLE_STEP_OF_REQUIREMENT : STEP_OF_REQUIREMENT;
  return Math.min(
    ONBOARDING_DONE,
    ...onboardingMissing(profile, simple).map((m) => stepOf.get(m) ?? ONBOARDING_DONE),
  );
}

/**
 * Which screen to show. `done`: onboarding was completed. `upgrade`: an older account that
 * only lacks the Phase 16 fields. Otherwise the saved step, never past a missing requirement.
 * @param {import('../profile/index.js').OwnProfile} profile
 * @param {boolean} [simple]  Phase 33: `onboarding.simple.v1`.
 * @returns {OnboardingStep}
 */
export function nextOnboardingStep(profile, simple = false) {
  if (profile.onboarding?.completedAt) return 'done';
  if (needsProfileUpgrade(profile)) return 'upgrade';
  const saved = Math.max(1, profile.onboarding?.step ?? 1);
  const number = Math.min(saved, firstBlockingStep(profile, simple));
  if (simple) {
    // The first simple step at or after the position (a number from the long flow, like 6 for
    // the bio, lands on the next simple step); never past a missing requirement.
    const found = SIMPLE_STEPS.find((name) => (SIMPLE_STEP_NUMBER.get(name) ?? 0) >= number);
    return /** @type {OnboardingStep} */ (found ?? 'summary');
  }
  return /** @type {OnboardingStep} */ (ONBOARDING_STEPS.at(number - 1));
}

/**
 * Server number of the screen at a 0-based position in a flow (Phase 33: the simple flow skips
 * numbers, see `SIMPLE_STEP_NUMBER`).
 * @param {readonly string[]} steps
 * @param {number} at
 */
function stepNumber(steps, at) {
  if (steps === SIMPLE_STEPS)
    return SIMPLE_STEP_NUMBER.get(steps.at(at) ?? 'summary') ?? ONBOARDING_DONE;
  return at + 1;
}

/**
 * The onboarding position and its moves. The server holds the position; `go` saves it and
 * writes the answer into the profile cache. `finish` asks the server to check every
 * requirement and complete onboarding (the profile goes live when its photos are approved).
 */
export function useOnboarding() {
  const { client, analytics = noAnalytics } = useServices();
  const queryClient = useQueryClient();
  const profile = useMyProfile();
  const data = profile.data;
  // Phase 33: the simpler onboarding (off = today's twelve screens and rules).
  const simple = useFlags()['onboarding.simple.v1'] === true;

  const save = useMutation({
    /** @param {number} step */
    mutationFn: (step) => saveOnboardingStep(client, { body: { step } }),
    onSuccess: async (state) => {
      // An older profile fetch still in flight must not undo the new position (Phase 33).
      await queryClient.cancelQueries({ queryKey: keys.me() });
      queryClient.setQueryData(keys.me(), (/** @type {any} */ old) =>
        old ? { ...old, onboarding: state } : old,
      );
    },
  });
  const complete = useMutation({
    mutationFn: () => completeOnboarding(client),
    onSuccess: () => {
      analytics.track('onboarding_completed');
      void queryClient.invalidateQueries({ queryKey: keys.me() });
      void queryClient.invalidateQueries({ queryKey: keys.deck() });
    },
  });

  const step = data ? nextOnboardingStep(data, simple) : null;
  /** @type {readonly string[]} */
  const steps = simple ? SIMPLE_STEPS : ONBOARDING_STEPS;
  const index = step ? steps.indexOf(step) : -1;

  /** Moves to a screen (1-based number), saving it on the server. */
  const goTo = useCallback(
    async (/** @type {number} */ number) => {
      const bounded = Math.min(Math.max(number, 1), ONBOARDING_DONE);
      await save.mutateAsync(bounded);
    },
    [save],
  );
  /** Marks the current screen done and moves on. */
  const next = useCallback(async () => {
    if (index < 0) return;
    analytics.track('onboarding_step_completed', { step: steps.at(index) ?? 'basics' });
    await goTo(stepNumber(steps, index + 1));
  }, [analytics, goTo, index, steps]);
  /** Back one screen. */
  const back = useCallback(async () => {
    if (index > 0) await goTo(stepNumber(steps, index - 1));
  }, [goTo, index, steps]);

  return {
    step,
    /** 0-based position of the current screen (-1 for `upgrade` and `done`). */
    index,
    total: steps.length,
    /** Phase 33: the screens of this flow, in order. */
    steps,
    isLoading: profile.isLoading,
    isError: profile.isError,
    /** The load error, if any (Phase 15A: `ACCOUNT_PENDING_REVIEW` routes to verification). */
    error: profile.error ?? null,
    profile: data ?? null,
    /** Phase 33: `onboarding.simple.v1` is on for this person. */
    simple,
    /** What still blocks finishing (photos being checked count with `simple`). */
    missing: data ? onboardingMissing(data, simple) : [],
    saving: save.isPending,
    next,
    back,
    goTo,
    /** Completes onboarding on the server. */
    finish: complete.mutateAsync,
    finishing: complete.isPending,
    finishError: complete.error,
  };
}
