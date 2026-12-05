// @ts-check
import { ageOn, legacyMissing, missingRequirements } from '../domain/profile.js';
import { promptCountOf } from './changes.js';

/**
 * @param {import('../ports.js').PhotoRecord} photo
 * @param {(key: string) => string} url
 */
const urlsOf = (photo, url) =>
  photo.status === 'approved' && photo.key1080 && photo.key400
    ? { w400: url(photo.key400), w1080: url(photo.key1080) }
    : null;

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
}) {
  const visible = photos.filter((p) => p.status !== 'deleted');
  const approved = visible.filter((p) => p.status === 'approved').length;
  const missing = missingRequirements(profile, approved, promptCountOf(sections));
  return {
    userId: publicId,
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
      urls: urlsOf(p, url),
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
 *   verification?: 'college' | 'id',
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
    collegeShortName: collegeShortName ?? shortNameOf(collegeName),
    ...v2Fields(profile),
  };
}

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
