// @ts-check
import {
  deleteProfileSection,
  getMyProfile,
  getProfileCatalogs,
  keys,
  putProfileSection,
  requestReverifyOtp,
  reverify,
  setGradYear,
  updateMyProfile,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/**
 * The client-side shapes of the profile contracts (`OwnProfile`, `OwnPhoto` in
 * `packages/contracts/src/common/entities.js`), spelled out so screens are type-checked.
 * @typedef {{ w400: string, w1080: string }} PhotoUrls
 * @typedef {{ id: string, position: number, status: 'pending' | 'approved' | 'rejected', urls: PhotoUrls | null, faces?: number | null }} OwnPhoto
 * @typedef {{
 *   userId: string,
 *   status: 'pending' | 'active' | 'hidden',
 *   name: string | null,
 *   gender: 0 | 1 | 2 | null,
 *   interestedIn: Array<0 | 1 | 2>,
 *   bio: string | null,
 *   age: number,
 *   minAge: number,
 *   maxAge: number,
 *   photos: OwnPhoto[],
 *   sections: unknown[],
 *   missing: Array<'name' | 'gender' | 'interestedIn' | 'photos'>,
 *   missingRequirements?: Requirement[],
 *   lookingFor?: string | null,
 *   relationshipStyle?: string | null,
 *   relationshipStyleVisibility?: 'profile' | 'matching_only' | 'hidden' | null,
 *   interests?: number[],
 *   drinking?: string | null,
 *   smoking?: string | null,
 *   workout?: string | null,
 *   diet?: string | null,
 *   languages?: number[],
 *   homeState?: string | null,
 *   heightCm?: number | null,
 *   course?: number | null,
 *   dealbreakers?: string[],
 *   onboarding?: { step: number, completedAt: string | null },
 *   onlyMyCollege?: boolean,
 *   graduation?: Graduation,
 *   privacy?: { mode: 'public' | 'private' | null, promptDue: boolean },
 *   profileState?: ProfileState,
 *   collegeFilter?: 'my_college' | 'all_colleges',
 *   collegeVisibility?: 'my_college' | 'all_colleges',
 * }} OwnProfile
 * @typedef {{
 *   status: 'pending' | 'active' | 'hidden' | 'under_review',
 *   completion: {
 *     percent: number,
 *     done: number,
 *     total: 9,
 *     items: Array<{ key: Requirement, state: 'done' | 'missing' | 'in_review', action: string }>,
 *     optional: Array<{ key: string, state: 'done' | 'missing' }>,
 *   },
 *   hidden: { reason: 'under_review' | 'complete_verification' | 'reverify_student' | 'choose_cover_photo' | 'update_profile', action: string | null } | null,
 *   activatedAt: string | null,
 *   showActivation: boolean,
 * }} ProfileState  Phase 24 (ADR 0117): computed on the server.
 * @typedef {{ version: number, limits: Record<string, number>, lookingFor: string[], relationshipStyles: string[], styleVisibility: string[], drinking: string[], smoking: string[], workout: string[], diet: string[], dealbreakerFields: string[], interestGroups: Array<{ id: number, key: string, interests: Array<{ id: number, retired?: boolean }> }>, promptIds: number[], courseGroups: Array<{ key: string, courses: number[] }>, languageIds: number[], states: string[] }} ProfileCatalog
 * @typedef {'name' | 'gender' | 'interestedIn' | 'photos' | 'lookingFor' | 'bio' | 'interests' | 'prompts' | 'privacy'} Requirement
 * @typedef {{ gradYear: number | null, status: 'ok' | 'due_soon' | 'lapsed' | 'needs_grad_year' | 'not_applicable', dueAt: string | null }} Graduation
 *   Phase 15A (ADR 0038).
 */

/** The signed-in user's own profile (`keys.me()`). */
export function useMyProfile() {
  const { client } = useServices();
  return useQuery({
    queryKey: keys.me(),
    queryFn: async () => /** @type {OwnProfile} */ (await getMyProfile(client)),
  });
}

/**
 * Edits profile fields. The response is the new profile, written straight into the cache.
 */
export function useUpdateProfile() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {NonNullable<Parameters<typeof updateMyProfile>[1]>['body']} body */
    mutationFn: (body) => updateMyProfile(client, { body }),
    onSuccess: async (profile) => {
      // Phase 33 (found on a slow network): a profile fetch that started before this save would
      // land afterwards and put the old answers back (the onboarding step then showed as not
      // done, with its choices empty). Cancel it first, as the photo moves do.
      await queryClient.cancelQueries({ queryKey: keys.me() });
      queryClient.setQueryData(keys.me(), profile);
      // The deck depends on preferences (genders, ages).
      void queryClient.invalidateQueries({ queryKey: keys.deck() });
    },
  });
}

/**
 * What a card's verification badge says (Phase 15A, ADR 0029), as an i18n key.
 * @param {{ verification?: 'college' | 'id' | 'face' }} card
 * @returns {'card.verified.college' | 'card.verified.id' | 'card.verified.face'}
 */
export function verificationKey(card) {
  // Phase 30 (D4): a face-verified account says "Face verified", never "College/ID verified".
  if (card.verification === 'face') return 'card.verified.face';
  return card.verification === 'id' ? 'card.verified.id' : 'card.verified.college';
}

/**
 * The college chip's text: the short name when there is one. Phase 30 (D4, A3): none for a
 * face-verified account, whose college is only claimed and never shown.
 * @param {{ collegeName: string, collegeShortName?: string | null, verification?: 'college' | 'id' | 'face' }} card
 * @returns {string | null}
 */
export const collegeChip = (card) =>
  card.verification === 'face' ? null : (card.collegeShortName ?? card.collegeName);

/**
 * Which graduation notice to show, or null (ADR 0038): ask for the year, remind before the
 * end of the year, or say the profile is paused.
 * @param {OwnProfile | undefined} profile
 * @returns {'graduation.needsYear' | 'graduation.dueSoon' | 'graduation.lapsed' | null}
 */
export function graduationNotice(profile) {
  switch (profile?.graduation?.status) {
    case 'needs_grad_year':
      return 'graduation.needsYear';
    case 'due_soon':
      return 'graduation.dueSoon';
    case 'lapsed':
      return 'graduation.lapsed';
    default:
      return null;
  }
}

/** The years a student can pick: this year (if graduation is still ahead) to six years on. */
export function gradYearChoices(now = new Date()) {
  const year = now.getUTCFullYear();
  const start = now.getUTCMonth() >= 6 ? year + 1 : year;
  return Array.from({ length: 7 }, (_, i) => start + i);
}

/** Graduation actions: the year for older accounts, and re-verification by college email. */
export function useGraduation() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.me() });
  return {
    setYear: useMutation({
      /** @param {number} gradYear */
      mutationFn: (gradYear) => setGradYear(client, { body: { gradYear } }),
      onSuccess: refresh,
    }),
    sendCode: useMutation({
      /** @param {string} email */
      mutationFn: (email) => requestReverifyOtp(client, { body: { email } }),
    }),
    confirm: useMutation({
      /** @param {{ email: string, code: string, gradYear: number }} body */
      mutationFn: (body) => reverify(client, { body }),
      onSuccess: refresh,
    }),
  };
}

/**
 * An existing account that became `pending` only because Phase 16 asks for more (ADR 0051):
 * the old requirements are met, the new ones are not, and it never used the saved onboarding
 * (its step is still 0, because it signed up before Phase 16). It gets the "Complete your
 * profile" screen, not the whole onboarding. A new account is told apart by its step: it has
 * saved at least the first screen by the time the old requirements are met. Keyed on these
 * fields, not on the hidden-reason marker, which can be lost when a profile is hidden and
 * unhidden.
 * @param {Pick<OwnProfile, 'missing' | 'missingRequirements' | 'onboarding'> | undefined} profile
 */
export function needsProfileUpgrade(profile) {
  return Boolean(
    profile &&
    profile.missing.length === 0 &&
    (profile.missingRequirements?.length ?? 0) > 0 &&
    !profile.onboarding?.completedAt &&
    (profile.onboarding?.step ?? 0) === 0,
  );
}

/** The versioned catalog (interests, prompts, courses, languages, states and enums), cached for an hour. */
export function useProfileCatalog() {
  const { client } = useServices();
  return useQuery({
    queryKey: ['vouch', 'catalog', 'profile'],
    queryFn: async () => /** @type {ProfileCatalog} */ (await getProfileCatalogs(client)),
    staleTime: 60 * 60 * 1000,
  });
}

/** The answered prompts of a profile, in order. @param {Pick<OwnProfile, 'sections'> | undefined} profile */
export function promptItems(profile) {
  const section = /** @type {Array<{ type: string, data?: any }>} */ (profile?.sections ?? []).find(
    (s) => s.type === 'prompts',
  );
  return /** @type {Array<{ promptId: number, answer: string }>} */ (section?.data?.items ?? []);
}

/**
 * Saves the whole prompts list (1 to 3 answers); an empty list removes the section.
 * The response of a removal is the profile again, so both write straight into the cache.
 */
export function useSavePrompts() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {Array<{ promptId: number, answer: string }>} items */
    mutationFn: async (items) => {
      if (items.length === 0) await deleteProfileSection(client, { params: { type: 'prompts' } });
      else {
        await putProfileSection(client, {
          params: { type: 'prompts' },
          body: { schemaVersion: 1, position: 0, data: { items } },
        });
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.me() }),
  });
}

/**
 * The message key of a profile save error: a link or phone number in text, an invalid catalog
 * id or anything else. @param {unknown} error
 * @returns {'profile.text.rejected' | 'common.error' | null}
 */
export function profileErrorKey(error) {
  if (!error) return null;
  return /** @type {{ code?: string }} */ (error).code === 'PROFILE_TEXT_REJECTED'
    ? 'profile.text.rejected'
    : 'common.error';
}

/** Toggles a catalog id in a list, keeping at most `max` (a new pick beyond it is ignored). @param {readonly number[]} list @param {number} id @param {number} max */
export function toggleId(list, id, max) {
  if (list.includes(id)) return list.filter((x) => x !== id);
  return list.length >= max ? [...list] : [...list, id];
}

/** Dealbreaker fields the person has a real answer for (ADR 0052). @param {Partial<OwnProfile>} profile */
export function dealbreakerChoices(profile) {
  const answered = (/** @type {string | null | undefined} */ v) =>
    Boolean(v) && v !== 'prefer_not' && v !== 'prefer_not_to_say';
  return /** @type {string[]} */ ([
    answered(profile.lookingFor) ? 'looking_for' : null,
    answered(profile.relationshipStyle) && profile.relationshipStyleVisibility !== 'hidden'
      ? 'relationship_style'
      : null,
    answered(profile.smoking) ? 'smoking' : null,
    answered(profile.diet) ? 'diet' : null,
  ]).filter((x) => x !== null);
}
