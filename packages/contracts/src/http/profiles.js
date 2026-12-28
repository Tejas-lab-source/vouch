// @ts-check
import { z } from 'zod';
import { AGE, Gender, InterestedIn } from '../common/codes.js';
import { PhotoId, Timestamp, Uuidv7 } from '../common/ids.js';
import {
  CourseId,
  Dealbreakers,
  Diet,
  Drinking,
  HeightCm,
  HomeState,
  Interests,
  Languages,
  LookingFor,
  PROFILE_LIMITS,
  ProfileCatalog,
  RelationshipStyle,
  Smoking,
  StyleVisibility,
  Workout,
} from '../catalogs/profile.js';
import { OnboardingState, OwnProfile, ProfileCard, SectionEntry } from '../common/entities.js';
import { SectionType } from '../sections/index.js';
import { defineEndpoint } from './endpoint.js';

export const getMyProfile = defineEndpoint({
  id: 'getMyProfile',
  module: 'profiles',
  method: 'GET',
  path: '/v1/me/profile',
  auth: 'user',
  summary: 'Read the signed-in user’s own profile.',
  response: { status: 200, schema: OwnProfile },
});

const Age = z.int().min(AGE.MIN).max(AGE.MAX);

export const updateMyProfile = defineEndpoint({
  id: 'updateMyProfile',
  module: 'profiles',
  method: 'PATCH',
  path: '/v1/me/profile',
  auth: 'user',
  summary: 'Edit profile fields and preferences. Send only the fields that change.',
  body: z
    .strictObject({
      name: z.string().trim().min(1).max(50).optional(),
      gender: Gender.optional(),
      interestedIn: InterestedIn.optional(),
      bio: z
        .string()
        .trim()
        .max(PROFILE_LIMITS.bioMax)
        .nullable()
        .optional()
        .describe(
          'Up to 500 characters, no links or phone numbers (Phase 16). Null clears it. A bio ' +
            'under 30 characters is saved but does not count: an active profile needs 30 or more ' +
            '(`bio` stays in `missingRequirements`). The request has no minimum so old clients keep working.',
        ),
      minAge: Age.optional(),
      maxAge: Age.optional(),
      onlyMyCollege: z.boolean().optional().describe('Phase 15A; off by default.'),
      // Phase 16 (ADR 0049): Profile v2. Optional fields take null to clear them.
      lookingFor: LookingFor.optional(),
      relationshipStyle: RelationshipStyle.nullable().optional(),
      relationshipStyleVisibility: StyleVisibility.nullable().optional(),
      interests: Interests.optional(),
      drinking: Drinking.nullable().optional(),
      smoking: Smoking.nullable().optional(),
      workout: Workout.nullable().optional(),
      diet: Diet.nullable().optional(),
      languages: Languages.optional(),
      homeState: HomeState.nullable().optional(),
      heightCm: HeightCm.nullable().optional(),
      course: CourseId.nullable().optional(),
      dealbreakers: Dealbreakers.optional(),
    })
    .refine((body) => Object.keys(body).length > 0, 'send at least one field')
    .refine(
      (body) =>
        body.minAge === undefined || body.maxAge === undefined || body.minAge <= body.maxAge,
      'minAge must not exceed maxAge',
    ),
  response: { status: 200, schema: OwnProfile },
});

export const putProfileSection = defineEndpoint({
  id: 'putProfileSection',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/profile/sections/{type}',
  auth: 'user',
  summary: 'Create or replace one profile section (extension point 9).',
  description:
    'Phase 16: `prompts` is the first section type (schemaVersion 1, `{ items: [{ promptId, answer }] }`, ' +
    '1–3 items). Any other type returns UNKNOWN_SECTION_TYPE.',
  params: z.strictObject({ type: SectionType }),
  body: z.strictObject({
    schemaVersion: z.int().min(1),
    position: z.int().min(0).max(50),
    data: z.unknown(),
  }),
  response: { status: 200, schema: SectionEntry },
  errors: ['UNKNOWN_SECTION_TYPE', 'PROFILE_TEXT_REJECTED'],
});

export const deleteProfileSection = defineEndpoint({
  id: 'deleteProfileSection',
  module: 'profiles',
  method: 'DELETE',
  path: '/v1/me/profile/sections/{type}',
  auth: 'user',
  summary: 'Remove one profile section (Phase 16). Idempotent.',
  params: z.strictObject({ type: SectionType }),
  response: { status: 200, schema: OwnProfile },
  errors: ['UNKNOWN_SECTION_TYPE'],
});

export const getProfileCatalogs = defineEndpoint({
  id: 'getProfileCatalogs',
  module: 'profiles',
  method: 'GET',
  path: '/v1/catalogs/profile',
  auth: 'user',
  summary: 'The Profile v2 catalogs: interests, prompts, courses, languages, states and enums.',
  description:
    'Ids only; labels ship in the apps (`@vouch/i18n`). Versioned (`version`) and cacheable: ' +
    'the response carries an `ETag` and `Cache-Control: private, max-age=3600`. Clients cache ' +
    'it by version.',
  response: { status: 200, schema: ProfileCatalog },
});

export const saveOnboardingStep = defineEndpoint({
  id: 'saveOnboardingStep',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/onboarding/step',
  auth: 'user',
  summary: 'Save the onboarding step the person reached (Phase 16, ADR 0053).',
  description:
    'Idempotent. Going back is allowed; going past the first missing required step is ' +
    'VALIDATION_FAILED. The device keeps a copy only as a cache.',
  body: z.strictObject({ step: z.int().min(0).max(12) }),
  response: { status: 200, schema: OnboardingState },
});

export const completeOnboarding = defineEndpoint({
  id: 'completeOnboarding',
  module: 'profiles',
  method: 'POST',
  path: '/v1/me/onboarding/complete',
  auth: 'user',
  summary: 'Finish onboarding; the server checks every requirement (Phase 16, ADR 0053).',
  description:
    'Sets `onboardingCompletedAt` and emits `profile.onboarded.v1` once. Repeating it returns ' +
    'the same time. Missing requirements are `ONBOARDING_INCOMPLETE` with `details.missing`.',
  response: {
    status: 200,
    schema: z.strictObject({
      completedAt: Timestamp,
      status: z.enum(['pending', 'active', 'hidden']),
    }),
  },
  errors: ['ONBOARDING_INCOMPLETE'],
});

export const deleteMyPhoto = defineEndpoint({
  id: 'deleteMyPhoto',
  module: 'profiles',
  method: 'DELETE',
  path: '/v1/me/photos/{id}',
  auth: 'user',
  summary: 'Remove one of your photos (pending, approved or rejected) and its stored files.',
  description:
    'Idempotent: deleting a photo that is already gone returns the current profile. A photo still being processed is discarded when processing ends.',
  params: z.strictObject({ id: PhotoId }),
  response: { status: 200, schema: OwnProfile },
});

export const reorderMyPhotos = defineEndpoint({
  id: 'reorderMyPhotos',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/photos/order',
  auth: 'user',
  summary: 'Set the order of your photos; the first is the main photo.',
  description:
    'List every current photo (pending, approved or rejected) exactly once. Repeating the same ' +
    'order returns the same profile. A missing, unknown or repeated id is VALIDATION_FAILED.',
  body: z.strictObject({ photoIds: z.array(PhotoId).min(1).max(6) }),
  response: { status: 200, schema: OwnProfile },
});

/**
 * The fields an owner may show on the preview card (Phase 20, ADR 0080). The first name, age,
 * verified badge, college and one cover photo are always shown and are not in this list.
 */
export const PREVIEW_FIELDS = Object.freeze([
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
]);
export const PreviewField = z.enum(/** @type {[string, ...string[]]} */ ([...PREVIEW_FIELDS]));

export const ProfilePrivacy = z.strictObject({
  enabled: z
    .boolean()
    .describe(
      'False while the `profile.privacy.v1` flag is off: the person cannot change privacy.',
    ),
  mode: z.enum(['public', 'private']).nullable().describe('Null until the person has chosen.'),
  chosenAt: Timestamp.nullable(),
  promptDue: z.boolean().describe('Show the one-time prompt (existing users, not yet chosen).'),
  visibleFields: z.array(PreviewField).max(PREVIEW_FIELDS.length),
  coverPhotoId: PhotoId.nullable(),
  eligiblePhotoIds: z
    .array(PhotoId)
    .max(6)
    .describe('Approved photos that may be the cover (a clear photo of your verified face).'),
  privateAvailable: z.boolean(),
  unavailableReason: z
    .enum(['no_photo', 'no_face_verification', 'no_matching_photo'])
    .nullable()
    .describe('Why private mode is unavailable, so the app can say how to fix it.'),
  movePending: z
    .boolean()
    .describe('Photos are still being moved; they stay hidden until the move finishes.'),
});

export const getProfilePrivacy = defineEndpoint({
  id: 'getProfilePrivacy',
  module: 'profiles',
  method: 'GET',
  path: '/v1/me/profile-privacy',
  auth: 'user',
  summary: 'Read your profile privacy settings (Phase 20, ADR 0080).',
  description:
    'Checks which photos can be the cover (compares approved photos with your verified face ' +
    'the first time, then remembers the answer).',
  response: { status: 200, schema: ProfilePrivacy },
});

export const putProfilePrivacy = defineEndpoint({
  id: 'putProfilePrivacy',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/profile-privacy',
  auth: 'user',
  summary: 'Choose public or private, the fields the preview shows, and the cover photo.',
  description:
    'Send any of the three. Private needs an eligible cover photo (`PROFILE_PRIVACY_NO_COVER`). ' +
    'Switching to private hides other photos from non-matches at once; the files move in the ' +
    'background. Switching to public shows everything at once. Repeating a request is safe. ' +
    'Refused with `PROFILE_PRIVACY_UNAVAILABLE` while the flag is off.',
  body: z.strictObject({
    mode: z.enum(['public', 'private']).optional(),
    visibleFields: z.array(PreviewField).max(PREVIEW_FIELDS.length).optional(),
    coverPhotoId: PhotoId.optional(),
  }),
  response: { status: 200, schema: ProfilePrivacy },
  errors: ['PROFILE_PRIVACY_NO_COVER', 'PROFILE_PRIVACY_UNAVAILABLE'],
});

export const snoozeProfilePrivacyPrompt = defineEndpoint({
  id: 'snoozeProfilePrivacyPrompt',
  module: 'profiles',
  method: 'POST',
  path: '/v1/me/profile-privacy/prompt-dismissed',
  auth: 'user',
  summary: 'Dismiss the one-time privacy prompt for now (it asks again later).',
  response: { status: 200, schema: ProfilePrivacy },
});

export const getProfilePreview = defineEndpoint({
  id: 'getProfilePreview',
  module: 'profiles',
  method: 'GET',
  path: '/v1/me/profile/preview',
  auth: 'user',
  summary: '"See as others see you": your card as a stranger sees it.',
  response: { status: 200, schema: z.strictObject({ card: ProfileCard }) },
});

// --- Phase 24: discovery clusters and college settings (ADRs 0113, 0115) -------------------

export const CollegeSetting = z.enum(['my_college', 'all_colleges']);

export const DiscoveryClusterEntry = z.strictObject({
  id: Uuidv7,
  name: z.string().min(1).max(100),
  city: z.string().min(1).max(100),
  isHome: z.boolean(),
  lowActivity: z
    .boolean()
    .describe('Few active students here yet. Never a count: counts are not published.'),
  selectable: z
    .boolean()
    .optional()
    .describe(
      'Phase 24 (D4): whether it can be chosen now. False for a low-activity cluster that is ' +
        'neither home nor the current choice (shown as "Few people here yet").',
    ),
});

export const DiscoverySettings = z.strictObject({
  homeCluster: DiscoveryClusterEntry,
  discoveryCluster: DiscoveryClusterEntry.describe('Equals the home cluster when none is chosen.'),
  collegeFilter: CollegeSetting.describe('Who you see in Discover (effective value).'),
  collegeVisibility: CollegeSetting.describe('Who may see your profile.'),
  filterLocked: z
    .boolean()
    .describe('True when your visibility is `my_college`: the filter stays on your college.'),
  filterAvailable: z
    .boolean()
    .describe('False outside your home cluster: `my_college` cannot be chosen there.'),
  clusterSwitchAllowed: z
    .boolean()
    .describe(
      'False when the flag is off, your profile is not active, or your visibility is `my_college`.',
    ),
  notice: z
    .enum(['cluster_reset'])
    .nullable()
    .describe('`cluster_reset`: the cluster you chose is gone, so you are back home.'),
  version: z.int().min(0),
  verifiedStudentsOnly: z
    .boolean()
    .optional()
    .describe(
      'Phase 30 (ADR 0139): "Only show verified students" (college email or student ID). Off by ' +
        'default; works both ways: with it on you see only verified students, and only verified ' +
        'students see you.',
    ),
  faceNoticeDue: z
    .boolean()
    .optional()
    .describe(
      'Phase 30 (correction A4): show the one-time notice about face-verified accounts (with ' +
        'the switch) now. Until it is seen, face-verified accounts are kept out of Discover.',
    ),
});

export const listDiscoveryClusters = defineEndpoint({
  id: 'listDiscoveryClusters',
  module: 'profiles',
  method: 'GET',
  path: '/v1/discovery/clusters',
  auth: 'user',
  summary: 'Clusters you may discover in (Phase 24, ADR 0113).',
  description:
    'Your home cluster always, plus clusters with enough active students. Never returns counts.',
  response: {
    status: 200,
    schema: z.strictObject({ clusters: z.array(DiscoveryClusterEntry).max(500) }),
  },
});

export const getDiscoverySettings = defineEndpoint({
  id: 'getDiscoverySettings',
  module: 'profiles',
  method: 'GET',
  path: '/v1/me/discovery-settings',
  auth: 'user',
  summary: 'Your home and discovery cluster and college settings (Phase 24).',
  response: { status: 200, schema: DiscoverySettings },
});

export const putDiscoverySettings = defineEndpoint({
  id: 'putDiscoverySettings',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/discovery-settings',
  auth: 'user',
  summary: 'Change the discovery cluster, college filter or college visibility (Phase 24).',
  description:
    'Send any of them. `clusterId: null` returns home. Leaving home turns the `my_college` ' +
    'filter off (`autoChanged`). `collegeVisibility: my_college` brings you back home and ' +
    'locks the filter. Errors: `DISCOVERY_CLUSTER_UNAVAILABLE`, `DISCOVERY_FILTER_LOCKED`, ' +
    '`COLLEGE_FILTER_NOT_AVAILABLE`, `FEATURE_DISABLED`, `PROFILE_INCOMPLETE` (switching needs ' +
    'an active profile), `RATE_LIMITED`. Repeating a request is safe. Phase 30: a face-verified ' +
    'account cannot choose `my_college` (`STUDENT_VERIFICATION_REQUIRED`): a claimed college ' +
    'never counts as theirs.',
  body: z.strictObject({
    clusterId: Uuidv7.nullable().optional(),
    collegeFilter: CollegeSetting.optional(),
    collegeVisibility: CollegeSetting.optional(),
    verifiedStudentsOnly: z.boolean().optional().describe('Phase 30 (ADR 0139).'),
    faceNoticeSeen: z
      .literal(true)
      .optional()
      .describe('Phase 30 (A4): the one-time notice about face-verified accounts was shown.'),
  }),
  response: {
    status: 200,
    schema: DiscoverySettings.extend({
      autoChanged: z.array(z.enum(['collegeFilter', 'discoveryCluster'])),
    }),
  },
  errors: [
    'DISCOVERY_CLUSTER_UNAVAILABLE',
    'DISCOVERY_FILTER_LOCKED',
    'COLLEGE_FILTER_NOT_AVAILABLE',
    'FEATURE_DISABLED',
    'PROFILE_INCOMPLETE',
    'RATE_LIMITED',
    'STUDENT_VERIFICATION_REQUIRED',
  ],
});

export const markActivationSeen = defineEndpoint({
  id: 'markActivationSeen',
  module: 'profiles',
  method: 'PUT',
  path: '/v1/me/profile/activation-seen',
  auth: 'user',
  summary: 'The one-time "Your profile is ready" screen was shown (Phase 24, ADR 0118).',
  response: { status: 200, schema: z.strictObject({ seen: z.literal(true) }) },
});

export const profilesEndpoints = [
  getMyProfile,
  updateMyProfile,
  putProfileSection,
  deleteProfileSection,
  getProfileCatalogs,
  saveOnboardingStep,
  completeOnboarding,
  deleteMyPhoto,
  reorderMyPhotos,
  getProfilePrivacy,
  putProfilePrivacy,
  snoozeProfilePrivacyPrompt,
  getProfilePreview,
  // Phase 24.
  listDiscoveryClusters,
  getDiscoverySettings,
  putDiscoverySettings,
  markActivationSeen,
];
