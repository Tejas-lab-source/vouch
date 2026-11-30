// @ts-check
import {
  getMyProfile,
  keys,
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
 * @typedef {{ id: string, position: number, status: 'pending' | 'approved' | 'rejected', urls: PhotoUrls | null }} OwnPhoto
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
 *   onlyMyCollege?: boolean,
 *   graduation?: Graduation,
 * }} OwnProfile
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
    onSuccess: (profile) => {
      queryClient.setQueryData(keys.me(), profile);
      // The deck depends on preferences (genders, ages).
      void queryClient.invalidateQueries({ queryKey: keys.deck() });
    },
  });
}

/**
 * What a card's verification badge says (Phase 15A, ADR 0029), as an i18n key.
 * @param {{ verification?: 'college' | 'id' }} card
 * @returns {'card.verified.college' | 'card.verified.id'}
 */
export function verificationKey(card) {
  return card.verification === 'id' ? 'card.verified.id' : 'card.verified.college';
}

/** The college chip's text: the short name when there is one. @param {{ collegeName: string, collegeShortName?: string }} card */
export const collegeChip = (card) => card.collegeShortName ?? card.collegeName;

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
