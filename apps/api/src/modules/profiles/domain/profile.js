// @ts-check

/** A profile needs this many approved photos to become active. */
export const MIN_APPROVED_PHOTOS = 2;

/** Default age preference for a new profile (owner decision, roadmap Phase 6). */
export const DEFAULT_AGE_RANGE = Object.freeze({ min: 18, max: 30 });

/** Phase 16 (ADR 0051): the shortest bio an active profile may have. */
export const MIN_BIO_LENGTH = 30;
/** Phase 16: an active profile needs at least this many interests, and 1 prompt. */
export const MIN_INTERESTS = 3;
export const MIN_PROMPTS = 1;

/** @typedef {'pending' | 'active' | 'hidden'} ProfileStatus */
/** @typedef {'name' | 'gender' | 'interestedIn' | 'photos'} LegacyRequirement */
/** @typedef {LegacyRequirement | 'lookingFor' | 'bio' | 'interests' | 'prompts' | 'privacy'} Requirement */

/** The four requirements older clients know (`OwnProfile.missing`). */
export const LEGACY_REQUIREMENTS = Object.freeze(['name', 'gender', 'interestedIn', 'photos']);

/**
 * What a profile still needs before it can be shown to others. Empty means complete.
 * Phase 16: also looking for, a bio of 30 or more characters, 3 or more interests and 1 prompt.
 * Phase 33 (`onboarding.simple.v1`): a profile on the simple rules (`simpleRulesAt` set) does not
 * need a bio or prompts; they stay optional.
 * @param {{ name: string | null, gender: number | null, interestedIn: readonly number[], bio?: string | null, lookingFor?: string | null, interests?: readonly number[], visibilityMode?: 'public' | 'private' | null, simpleRulesAt?: Date | null }} profile
 * @param {number} approvedPhotos
 * @param {number} promptCount  Answered prompts (the `prompts` section).
 * @returns {Requirement[]}
 */
export function missingRequirements(profile, approvedPhotos, promptCount) {
  /** @type {Requirement[]} */
  const missing = [];
  if (!profile.name) missing.push('name');
  if (profile.gender === null) missing.push('gender');
  if (profile.interestedIn.length === 0) missing.push('interestedIn');
  if (approvedPhotos < MIN_APPROVED_PHOTOS) missing.push('photos');
  if (!profile.lookingFor) missing.push('lookingFor');
  const simple = Boolean(profile.simpleRulesAt);
  if (!simple && (profile.bio ?? '').trim().length < MIN_BIO_LENGTH) missing.push('bio');
  if ((profile.interests ?? []).length < MIN_INTERESTS) missing.push('interests');
  if (!simple && promptCount < MIN_PROMPTS) missing.push('prompts');
  // Phase 20 (ADR 0080): a new person must choose; existing people were migrated to public.
  if (profile.visibilityMode === null) missing.push('privacy');
  return missing;
}

/**
 * The part of `missing` older clients understand.
 * @param {readonly Requirement[]} missing
 * @returns {LegacyRequirement[]}
 */
export const legacyMissing = (missing) =>
  /** @type {LegacyRequirement[]} */ (missing.filter((m) => LEGACY_REQUIREMENTS.includes(m)));

/** Values that are stored but are not an answer to match on (owner decision D3, ADR 0052). */
const NOT_AN_ANSWER = new Set(['prefer_not', 'prefer_not_to_say', 'not_sure']);

/**
 * Dealbreakers must name fields the person answered with a real value: `prefer_not` and
 * friends never match or exclude anyone, and a hidden relationship style is "not used at all".
 * Languages and home state are not allowed by the contract.
 * @param {{ dealbreakers: readonly string[], lookingFor?: string | null, relationshipStyle?: string | null, relationshipStyleVisibility?: string | null, smoking?: string | null, diet?: string | null }} p
 * @returns {string[]}  The dealbreakers that cannot apply.
 */
export function invalidDealbreakers(p) {
  /** @type {Record<string, string | null | undefined>} */
  const answers = {
    looking_for: p.lookingFor,
    relationship_style: p.relationshipStyleVisibility === 'hidden' ? null : p.relationshipStyle,
    smoking: p.smoking,
    diet: p.diet,
  };
  return p.dealbreakers.filter((field) => {
    const value = new Map(Object.entries(answers)).get(field);
    return !value || NOT_AN_ANSWER.has(value);
  });
}

/**
 * Status after a change. `pending → active` when complete, `active → pending` when it stops
 * being complete (for example a photo was deleted). `hidden` is only left by an explicit
 * unhide (a later phase), so changes never move a profile out of it.
 * @param {ProfileStatus} current
 * @param {readonly Requirement[]} missing
 * @returns {ProfileStatus}
 */
export function nextStatus(current, missing) {
  if (current === 'hidden') return 'hidden';
  return missing.length === 0 ? 'active' : 'pending';
}

/**
 * Whole years between a birth date and `today` (calendar dates, UTC).
 * @param {string} birthDate  `YYYY-MM-DD`
 * @param {Date} today
 */
export function ageOn(birthDate, today) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const years = today.getUTCFullYear() - (y ?? 0);
  const beforeBirthday =
    today.getUTCMonth() + 1 < (m ?? 1) ||
    (today.getUTCMonth() + 1 === m && today.getUTCDate() < (d ?? 1));
  return beforeBirthday ? years - 1 : years;
}

/**
 * The age preference after an edit that may change only one end.
 * @param {{ minAge: number, maxAge: number }} current
 * @param {{ minAge?: number, maxAge?: number }} patch
 * @returns {{ minAge: number, maxAge: number } | null}  Null when min would exceed max.
 */
export function mergeAgeRange(current, patch) {
  const minAge = patch.minAge ?? current.minAge;
  const maxAge = patch.maxAge ?? current.maxAge;
  return minAge <= maxAge ? { minAge, maxAge } : null;
}

/**
 * The smallest photo position (0–5) not used by a pending or approved photo.
 * @param {readonly { position: number, status: string }[]} photos
 * @param {number} maxPhotos
 * @returns {number | null}  Null when every position is taken.
 */
export function nextPhotoPosition(photos, maxPhotos) {
  const taken = new Set(
    photos.filter((p) => p.status === 'pending' || p.status === 'approved').map((p) => p.position),
  );
  for (let position = 0; position < maxPhotos; position += 1) {
    if (!taken.has(position)) return position;
  }
  return null;
}
