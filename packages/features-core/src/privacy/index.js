// @ts-check
import {
  getProfilePreview,
  getProfilePrivacy,
  keys,
  putProfilePrivacy,
  snoozeProfilePrivacyPrompt,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/**
 * Private / public profiles on the client (Phase 20, ADR 0080). The server decides what anyone
 * may see; these hooks only read and change the owner's own settings.
 * @typedef {'bio' | 'lookingFor' | 'interests' | 'heightCm' | 'course' | 'homeState' | 'languages' | 'drinking' | 'smoking' | 'workout' | 'diet' | 'prompts'} PreviewField
 * @typedef {{
 *   enabled: boolean,
 *   mode: 'public' | 'private' | null,
 *   chosenAt: string | null,
 *   promptDue: boolean,
 *   visibleFields: PreviewField[],
 *   coverPhotoId: string | null,
 *   eligiblePhotoIds: string[],
 *   privateAvailable: boolean,
 *   unavailableReason: 'no_photo' | 'no_face_verification' | 'no_matching_photo' | null,
 *   movePending: boolean,
 * }} ProfilePrivacy
 */

/** The fields an owner may show on the preview card, in display order (mirrors the contract). */
export const PREVIEW_FIELDS = Object.freeze(
  /** @type {PreviewField[]} */ ([
    'bio',
    'lookingFor',
    'interests',
    'heightCm',
    'course',
    'homeState',
    'languages',
    'drinking',
    'smoking',
    'workout',
    'diet',
    'prompts',
  ]),
);

const PRIVACY = /** @type {const} */ (['vouch', 'profile-privacy']);
const PREVIEW = /** @type {const} */ (['vouch', 'profile-preview']);

/** Your privacy settings, with whether private mode is available and why not. */
export function useProfilePrivacy() {
  const { client } = useServices();
  return useQuery({
    queryKey: PRIVACY,
    queryFn: async () => /** @type {ProfilePrivacy} */ (await getProfilePrivacy(client)),
  });
}

/** Saves any of mode, visible fields and cover photo; the answer is the new settings. */
export function useSetProfilePrivacy() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ mode?: 'public' | 'private', visibleFields?: PreviewField[], coverPhotoId?: string }} body */
    mutationFn: (body) => putProfilePrivacy(client, { body }),
    onSuccess: (privacy) => {
      queryClient.setQueryData(PRIVACY, privacy);
      void queryClient.invalidateQueries({ queryKey: PREVIEW });
      void queryClient.invalidateQueries({ queryKey: keys.me() });
      void queryClient.invalidateQueries({ queryKey: keys.deck() });
    },
  });
}

/** "Not now" on the one-time prompt for existing users. */
export function useSnoozePrivacyPrompt() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => snoozeProfilePrivacyPrompt(client),
    onSuccess: (privacy) => {
      queryClient.setQueryData(PRIVACY, privacy);
      void queryClient.invalidateQueries({ queryKey: keys.me() });
    },
  });
}

/**
 * "See as others see you": your card as a stranger sees it. Photo URLs are signed or public,
 * so a failed image should call `refetch` once (graceful expiry).
 */
export function useProfilePreview() {
  const { client } = useServices();
  return useQuery({
    queryKey: PREVIEW,
    queryFn: async () => (await getProfilePreview(client)).card,
  });
}

/**
 * Whether a card is the preview variant, and what its lock teaser says (keys for `t`).
 * @param {{ view?: 'preview' | 'full', lockedPhotos?: number, lockedDetails?: boolean }} card
 * @returns {{ key: 'card.locked.both' | 'card.locked.photos' | 'card.locked.details', count: number } | null}
 */
export function lockTeaser(card) {
  if (card.view !== 'preview') return null;
  const photos = card.lockedPhotos ?? 0;
  if (photos > 0 && card.lockedDetails) return { key: 'card.locked.both', count: photos };
  if (photos > 0) return { key: 'card.locked.photos', count: photos };
  if (card.lockedDetails) return { key: 'card.locked.details', count: 0 };
  return null;
}

/**
 * Message key for why private mode is unavailable.
 * @param {ProfilePrivacy['unavailableReason']} reason
 */
export const unavailableKey = (reason) =>
  /** @type {const} */ ({
    no_photo: 'privacy.unavailable.noPhoto',
    no_face_verification: 'privacy.unavailable.noFace',
    no_matching_photo: 'privacy.unavailable.noMatch',
  })[reason ?? 'no_photo'];

/**
 * A same-app path that is safe to return to after another screen finishes (Phase 20 follow-up):
 * it must start with one slash and carry no scheme, host or backslash. Anything else is null.
 * @param {unknown} value
 * @returns {string | null}
 */
export function safeReturnTo(value) {
  if (typeof value !== 'string' || value.length > 200) return null;
  if (!/^\/(?!\/)[A-Za-z0-9/_\-?=&%.]*$/.test(value)) return null;
  return value;
}

/**
 * The verification screen's address, with the path to come back to once the check is done.
 * @param {string} returnTo
 */
export function verifyHref(returnTo) {
  const back = safeReturnTo(returnTo);
  return back ? `/verify?returnTo=${encodeURIComponent(back)}` : '/verify';
}
