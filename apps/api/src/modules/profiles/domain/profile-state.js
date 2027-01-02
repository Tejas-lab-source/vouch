// @ts-check
import { MIN_APPROVED_PHOTOS } from './profile.js';

/**
 * The nine things an active profile needs (Phase 24, ADR 0117, owner decision D3), in the order
 * the completion hub lists them. Same rules as `missingRequirements`.
 */
export const COMPLETION_ITEMS = Object.freeze([
  'name',
  'gender',
  'interestedIn',
  'photos',
  'lookingFor',
  'bio',
  'interests',
  'prompts',
  'privacy',
]);

/** Phase 33: with the simple rules, the bio and prompts are optional, not required. */
const SIMPLE_OPTIONAL = Object.freeze(['bio', 'prompts']);

/** Optional answers, shown separately; they never count towards the percentage. */
export const OPTIONAL_ITEMS = Object.freeze([
  'lifestyle',
  'languages',
  'course',
  'homeState',
  'heightCm',
  'relationshipStyle',
]);

/** Where each item is fixed: the client maps these to its own screens. */
const ACTION_OF = Object.freeze({
  name: 'edit_name',
  gender: 'edit_basics',
  interestedIn: 'edit_basics',
  photos: 'add_photos',
  lookingFor: 'edit_looking_for',
  bio: 'edit_bio',
  interests: 'edit_interests',
  prompts: 'edit_prompts',
  privacy: 'choose_privacy',
});

/**
 * Hidden reasons and what the student is told, safest first. Only these codes ever leave the
 * server: never who reported, what for, or anything about a review (non-negotiable rule 7,
 * owner decision D11). `account_deleted` is never shown.
 */
const HIDDEN_PRIORITY = /** @type {const} */ ([
  ['report', 'under_review'],
  ['priority_report', 'under_review'],
  ['verification_request', 'complete_verification'],
  ['graduation', 'reverify_student'],
  ['reverification', 'reverify_student'],
  ['no_cover', 'choose_cover_photo'],
  // Phase 30 (ADR 0140): a face account's main photo must be the face that passed the check.
  ['face_photo', 'use_own_main_photo'],
  ['profile_upgrade', 'update_profile'],
]);

/** The one action that clears each safe reason (none for a staff review). */
const HIDDEN_ACTION = Object.freeze({
  under_review: null,
  complete_verification: 'open_verification',
  reverify_student: 'open_reverification',
  choose_cover_photo: 'choose_cover_photo',
  use_own_main_photo: 'add_photos',
  update_profile: 'open_completion',
});

/**
 * The student's own profile status (Phase 24, ADR 0117). Computed on the server only, so every
 * client shows the same thing.
 * @param {{
 *   status: 'pending' | 'active' | 'hidden',
 *   hiddenReasons?: readonly string[],
 *   activatedAt?: Date | null,
 *   activationSeenAt?: Date | null,
 * }} profile
 * @param {readonly string[]} missing  `missingRequirements` for the profile.
 * @param {{ approved: number, inReview: number }} photos  Approved and still-in-review photos.
 * @param {Record<string, boolean>} optionalDone  Which optional answers are given (and, for the
 *   simple rules, `bio` and `prompts`).
 * @param {boolean} [simple]  Phase 33: the profile is on the simple rules (bio and prompts optional).
 */
export function profileStateOf(profile, missing, photos, optionalDone, simple = false) {
  const missingSet = new Set(missing);
  const items = COMPLETION_ITEMS.map((key) => {
    /** @type {'done' | 'missing' | 'in_review'} */
    let state = missingSet.has(key) ? 'missing' : 'done';
    // Phase 33: optional on the simple rules, so not in `missing`; say whether it is filled in.
    if (simple && SIMPLE_OPTIONAL.includes(key)) {
      state = new Map(Object.entries(optionalDone)).get(key) ? 'done' : 'missing';
    }
    // Photos still being checked do not count (D3), but the student is told they are waiting.
    if (
      key === 'photos' &&
      state === 'missing' &&
      photos.approved + photos.inReview >= MIN_APPROVED_PHOTOS
    ) {
      state = 'in_review';
    }
    const item = {
      key,
      state,
      action: /** @type {string} */ (new Map(Object.entries(ACTION_OF)).get(key)),
    };
    // Phase 33: on the simple rules the bio and prompts are optional (still listed, so older
    // clients keep their nine items; they are left out of the percentage).
    return simple && SIMPLE_OPTIONAL.includes(key) ? { ...item, required: false } : item;
  });
  const required = items.filter((i) => !('required' in i));
  // The percentage counts only what is required (so a simple profile can reach 100%). `done` and
  // `total` stay on all nine items (the contract's fixed total, which older clients show as
  // "n of 9"); on the old rules every item is required, so nothing changes there.
  const percent = Math.floor(
    (required.filter((i) => i.state === 'done').length / required.length) * 100,
  );
  const done = items.filter((i) => i.state === 'done').length;
  const total = /** @type {9} */ (items.length);

  const reasons = new Set(profile.hiddenReasons ?? []);
  const found = HIDDEN_PRIORITY.find(([code]) => reasons.has(code));
  const shown = found ? found[1] : null;
  const applies = profile.status === 'hidden' || shown === 'update_profile';
  const hidden =
    applies && shown
      ? { reason: shown, action: new Map(Object.entries(HIDDEN_ACTION)).get(shown) ?? null }
      : // Hidden with no safe reason (or only `account_deleted`): a neutral "under review".
        profile.status === 'hidden'
        ? { reason: /** @type {const} */ ('under_review'), action: null }
        : null;

  /** @type {'pending' | 'active' | 'hidden' | 'under_review'} */
  const status =
    profile.status === 'hidden'
      ? hidden?.reason === 'under_review'
        ? 'under_review'
        : 'hidden'
      : profile.status;

  return {
    status,
    completion: {
      percent,
      done,
      total,
      items,
      optional: OPTIONAL_ITEMS.map((key) => ({
        key,
        state: /** @type {'done' | 'missing'} */ (
          new Map(Object.entries(optionalDone)).get(key) ? 'done' : 'missing'
        ),
      })),
    },
    hidden,
    activatedAt: profile.activatedAt ? profile.activatedAt.toISOString() : null,
    // The one-time "you're live" screen (ADR 0118): due once, on any device, after activation.
    showActivation:
      profile.status === 'active' && Boolean(profile.activatedAt) && !profile.activationSeenAt,
  };
}
