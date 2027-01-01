// @ts-check
import {
  ageOn,
  legacyMissing,
  MIN_BIO_LENGTH,
  MIN_PROMPTS,
  missingRequirements,
} from '../domain/profile.js';
import { profileStateOf } from '../domain/profile-state.js';
import { promptCountOf } from './changes.js';

/**
 * Phase 20 (ADR 0082): a photo kept under the private prefix is not a URL a card may hold in the
 * cache. It is written as `SIGN_MARK + key` and turned into a short-lived signed URL when a
 * response is built for the owner, an active match or staff.
 */
export const SIGN_MARK = 'sign:';

/**
 * @param {import('../ports.js').PhotoRecord} photo
 * @param {(key: string) => string} url
 * @param {(key: string) => string} [signed]
 */
const urlsOf = (photo, url, signed = (/** @type {string} */ key) => `${SIGN_MARK}${key}`) => {
  if (photo.status !== 'approved' || !photo.key1080 || !photo.key400) return null;
  const make = photo.location === 'private' ? signed : url;
  return { w400: make(photo.key400), w1080: make(photo.key1080) };
};

/** @param {import('../ports.js').SectionRecord} s */
const sectionView = (s) => ({
  type: s.type,
  schemaVersion: s.schemaVersion,
  position: s.position,
  data: s.data,
});

/**
 * The owner's view of their profile (`OwnProfile`). Deleted photos are left out; rejected ones
 * stay, with `urls: null`, so the owner sees what happened.
 * @param {{
 *   profile: import('../ports.js').ProfileRecord,
 *   publicId: string,
 *   photos: readonly import('../ports.js').PhotoRecord[],
 *   sections: readonly import('../ports.js').SectionRecord[],
 *   url: (key: string) => string,
 *   now: Date,
 *   graduation?: { gradYear: number | null, status: 'ok' | 'due_soon' | 'lapsed' | 'needs_grad_year' | 'not_applicable', dueAt: string | null } | null,
 *   signedUrl?: (key: string) => string,
 *   promptDue?: boolean,
 * }} input
 */
export function ownProfileView({
  profile,
  publicId,
  photos,
  sections,
  url,
  now,
  graduation = null,
  signedUrl,
  promptDue = false,
}) {
  const visible = photos.filter((p) => p.status !== 'deleted');
  const approved = visible.filter((p) => p.status === 'approved').length;
  const missing = missingRequirements(profile, approved, promptCountOf(sections));
  const inReview = visible.filter((p) => p.status === 'pending').length;
  const profileState = profileStateOf(
    profile,
    missing,
    { approved, inReview },
    {
      lifestyle: Boolean(profile.drinking || profile.smoking || profile.workout || profile.diet),
      languages: (profile.languages ?? []).length > 0,
      course: profile.course !== null && profile.course !== undefined,
      homeState: Boolean(profile.homeState),
      heightCm: profile.heightCm !== null && profile.heightCm !== undefined,
      relationshipStyle: Boolean(profile.relationshipStyle),
      bio: (profile.bio ?? '').trim().length >= MIN_BIO_LENGTH,
      prompts: promptCountOf(sections) >= MIN_PROMPTS,
    },
    Boolean(profile.simpleRulesAt),
  );
  return {
    userId: publicId,
    // Phase 24 (ADR 0117): the server-computed status card and completion hub.
    profileState,
    // Phase 24 (ADRs 0113, 0115): the student's own discovery settings, read-only here.
    collegeFilter: profile.collegeFilter ?? 'all_colleges',
    collegeVisibility: profile.collegeVisibility ?? 'all_colleges',
    status: profile.status,
    name: profile.name,
    gender: profile.gender,
    interestedIn: profile.interestedIn,
    bio: profile.bio,
    age: ageOn(profile.birthDate, now),
    minAge: profile.minAge,
    maxAge: profile.maxAge,
    photos: visible.map((p) => ({
      id: p.id,
      position: p.position,
      status: /** @type {'pending' | 'approved' | 'rejected'} */ (p.status),
      urls: urlsOf(p, url, signedUrl),
      // Phase 33: null when the automatic check did not count faces.
      faces: p.status === 'approved' ? (p.faceCount ?? null) : null,
    })),
    sections: sections.map(sectionView),
    missing: legacyMissing(missing),
    missingRequirements: missing,
    onlyMyCollege: profile.onlyMyCollege ?? false,
    ...(graduation ? { graduation } : {}),
    // Phase 16 (ADR 0049, 0052). The owner always sees their own answers, hidden or not.
    lookingFor: profile.lookingFor ?? null,
    relationshipStyle: profile.relationshipStyle ?? null,
    relationshipStyleVisibility: profile.relationshipStyleVisibility ?? null,
    interests: profile.interests ?? [],
    drinking: profile.drinking ?? null,
    smoking: profile.smoking ?? null,
    workout: profile.workout ?? null,
    diet: profile.diet ?? null,
    languages: profile.languages ?? [],
    homeState: profile.homeState ?? null,
    heightCm: profile.heightCm ?? null,
    course: profile.course ?? null,
    dealbreakers: profile.dealbreakers ?? [],
    privacy: { mode: profile.visibilityMode ?? null, promptDue },
    onboarding: {
      step: profile.onboardingStep ?? 0,
      completedAt: profile.onboardingCompletedAt
        ? profile.onboardingCompletedAt.toISOString()
        : null,
    },
  };
}

/**
 * The card other users see (`ProfileCard`): approved photos only, age instead of birth date.
 * Null when the profile cannot be shown (no name, gender or approved photo).
 * @param {{
 *   profile: import('../ports.js').ProfileRecord,
 *   publicId: string,
 *   collegeName: string,
 *   photos: readonly import('../ports.js').PhotoRecord[],
 *   sections: readonly import('../ports.js').SectionRecord[],
 *   url: (key: string) => string,
 *   now: Date,
 *   collegeShortName?: string | null,
 *   verification?: 'college' | 'id' | 'face',
 * }} input
 */
export function cardView({
  profile,
  publicId,
  collegeName,
  collegeShortName = null,
  verification = 'college',
  photos,
  sections,
  url,
  now,
}) {
  const urls = photos.map((p) => urlsOf(p, url)).filter((u) => u !== null);
  if (!profile.name || profile.gender === null || urls.length === 0) return null;
  return {
    userId: publicId,
    name: profile.name,
    age: ageOn(profile.birthDate, now),
    gender: profile.gender,
    collegeName,
    bio: profile.bio,
    photos: urls.slice(0, 6),
    sections: sections.map(sectionView),
    // Phase 15A (ADR 0029): how the student was verified, and the chip's short name.
    verification,
    // Phase 30 (ADR 0142): no college chip for a face-verified account.
    ...(verification === 'face'
      ? {}
      : { collegeShortName: collegeShortName ?? shortNameOf(collegeName) }),
    ...v2Fields(profile),
  };
}

/** @param {any} full */
const hasPrompts = (full) =>
  full.sections.some(
    (/** @type {{ type: string, data: any }} */ s) => s.type === 'prompts' && s.data?.items?.length,
  );

/**
 * Which preview fields the profile has an answer for (ADR 0080): what the full card would show.
 * @param {import('../ports.js').ProfileRecord} profile
 * @param {any} full
 * @returns {Set<string>}
 */
function answeredFields(profile, full) {
  const answered = new Set();
  if (full.bio) answered.add('bio');
  if (profile.lookingFor) answered.add('lookingFor');
  if (profile.interests?.length) answered.add('interests');
  if (profile.heightCm) answered.add('heightCm');
  if (profile.course) answered.add('course');
  if (profile.homeState) answered.add('homeState');
  if (profile.languages?.length) answered.add('languages');
  for (const f of ['drinking', 'smoking', 'workout', 'diet']) {
    if (new Map(Object.entries(profile)).get(f)) answered.add(f);
  }
  if (hasPrompts(full)) answered.add('prompts');
  return answered;
}

/**
 * The preview card of a private profile (ADR 0080): first name, age, verified badge, college and
 * ONE cover photo, plus only the fields the owner chose. The relationship style is not a preview
 * field, so it is never on a preview (the stricter rule wins, ADR 0052). Built from the FULL
 * card so the full card's own rules (answered fields only) still apply, then cut down.
 * @param {{ full: any, cover: { w400: string, w1080: string }, visible: readonly string[], profile: import('../ports.js').ProfileRecord, lockedPhotos: number }} input
 */
export function previewCardView({ full, cover, visible, profile, lockedPhotos }) {
  const show = new Set(visible);
  /** @type {Map<string, unknown>} */
  const picked = new Map();
  const fullFields = new Map(Object.entries(full));
  for (const key of ['lookingFor', 'interests', 'heightCm', 'course', 'homeState', 'languages']) {
    const value = fullFields.get(key);
    if (show.has(key) && value !== undefined) picked.set(key, value);
  }
  const details = Object.fromEntries(picked);
  const lifestyle = Object.fromEntries(
    Object.entries(/** @type {Record<string, string>} */ (full.lifestyle ?? {})).filter(([name]) =>
      show.has(name),
    ),
  );
  if (Object.keys(lifestyle).length > 0) details.lifestyle = lifestyle;
  const hidden =
    [...answeredFields(profile, full)].some((f) => !show.has(f)) ||
    full.relationshipStyle !== undefined;
  return {
    userId: full.userId,
    name: firstNameOf(full.name),
    age: full.age,
    gender: full.gender,
    collegeName: full.collegeName,
    collegeShortName: full.collegeShortName,
    verification: full.verification,
    bio: show.has('bio') ? full.bio : null,
    photos: [cover],
    sections: show.has('prompts') ? full.sections : [],
    ...details,
    view: /** @type {const} */ ('preview'),
    lockedPhotos,
    lockedDetails: hidden,
  };
}

/**
 * The first name (ADR 0080): the part before the first space.
 * @param {string} name
 */
export const firstNameOf = (name) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The Profile v2 part of a card. Only answered fields appear. The relationship style appears
 * ONLY when its owner chose `profile` visibility (ADR 0052); `matching_only` and `hidden`
 * never reach a card.
 * @param {import('../ports.js').ProfileRecord} profile
 */
export function v2Fields(profile) {
  const lifestyle = Object.fromEntries(
    [
      ['drinking', profile.drinking],
      ['smoking', profile.smoking],
      ['workout', profile.workout],
      ['diet', profile.diet],
    ].filter(([, value]) => value),
  );
  return {
    ...(profile.lookingFor ? { lookingFor: profile.lookingFor } : {}),
    ...(profile.interests?.length ? { interests: profile.interests } : {}),
    ...(Object.keys(lifestyle).length > 0 ? { lifestyle } : {}),
    ...(profile.languages?.length ? { languages: profile.languages } : {}),
    ...(profile.homeState ? { homeState: profile.homeState } : {}),
    ...(profile.heightCm ? { heightCm: profile.heightCm } : {}),
    ...(profile.course ? { course: profile.course } : {}),
    ...(profile.relationshipStyle && profile.relationshipStyleVisibility === 'profile'
      ? { relationshipStyle: profile.relationshipStyle }
      : {}),
  };
}

/**
 * A short name for the college chip when none is configured: the name up to the first comma
 * or dash, cut at 40 characters.
 * @param {string} name
 */
export function shortNameOf(name) {
  const head = name.split(/[,–—]| - /)[0]?.trim() || name;
  return head.length <= 40 ? head : `${head.slice(0, 39).trimEnd()}…`;
}
