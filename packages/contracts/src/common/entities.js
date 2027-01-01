// @ts-check
import { z } from 'zod';
import { AGE, Gender, MESSAGE_BODY, MessageKind } from './codes.js';
import {
  CourseId,
  Dealbreakers,
  Diet,
  Drinking,
  HeightCm,
  HomeState,
  InterestId,
  LanguageId,
  StoredInterests,
  Languages,
  LookingFor,
  PROFILE_LIMITS,
  PromptId,
  RelationshipStyle,
  Smoking,
  StyleVisibility,
  Workout,
} from '../catalogs/profile.js';
import { ClientMsgId, ConversationId, PhotoId, PublicUserId, Seq, Timestamp } from './ids.js';

/** CDN URLs of a photo's two WebP variants. */
export const PhotoUrls = z.strictObject({
  w400: z.url({ protocol: /^https?$/ }).describe('400 px variant, used in decks.'),
  w1080: z.url({ protocol: /^https?$/ }).describe('1080 px variant, used in detail views.'),
});

/**
 * Phase 25 (ADR 0127): a feed image — both sizes, plus the size and dominant colour of the
 * 1080 variant for new uploads, so clients can reserve the box and paint a placeholder.
 */
export const SizedPhotoUrls = z.strictObject({
  ...PhotoUrls.shape,
  width: z.int().min(1).max(20000).optional(),
  height: z.int().min(1).max(20000).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/)
    .optional(),
});

/** One profile section as stored and returned (extension point 9). */
export const SectionEntry = z.strictObject({
  type: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  schemaVersion: z.int().min(1),
  position: z.int().min(0),
  data: z.unknown().describe('Validated against the zod schema registered for `type`.'),
});

/** One answered prompt (Phase 16, ADR 0050): the prompt id and the person's answer. */
export const PromptAnswer = z.strictObject({
  promptId: PromptId,
  answer: z.string().min(PROFILE_LIMITS.promptAnswerMin).max(PROFILE_LIMITS.promptAnswerMax),
});

/** Lifestyle answers; absent fields were not answered. `prefer_not` is shown as "Prefer not to say". */
export const Lifestyle = z.strictObject({
  drinking: Drinking.optional(),
  smoking: Smoking.optional(),
  workout: Workout.optional(),
  diet: Diet.optional(),
});

/**
 * The profile card other users see. Age is derived; birth date is never exposed.
 * `sections` is empty in v1.
 */
export const ProfileCard = z.strictObject({
  userId: PublicUserId,
  name: z.string().min(1).max(50),
  age: z.int().min(AGE.MIN).max(AGE.MAX),
  gender: Gender,
  collegeName: z.string().min(1).max(200),
  bio: z.string().max(500).nullable(),
  photos: z.array(PhotoUrls).min(1).max(6),
  sections: z.array(SectionEntry),
  verification: z
    .enum(['college', 'id', 'face'])
    .optional()
    .describe(
      'Phase 15A (ADR 0029): `college` = verified with a college email; `id` = verified with a ' +
        'student ID reviewed by staff. Shown as "College verified" / "ID verified". Phase 30 ' +
        '(ADR 0142): `face` = a live face check only, shown as "Face verified" with no college ' +
        'chip; only apps from 1.1.0 receive it (older apps must update first).',
    ),
  collegeShortName: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe('Phase 15A: the short name for the college chip (falls back to collegeName).'),
  lookingFor: LookingFor.optional().describe('Phase 16 (ADR 0049).'),
  interests: StoredInterests.optional().describe(
    'Phase 16: catalog ids; clients highlight shared ones.',
  ),
  prompts: z.array(PromptAnswer).max(PROFILE_LIMITS.promptsMax).optional(),
  lifestyle: Lifestyle.optional(),
  languages: Languages.optional(),
  homeState: HomeState.optional(),
  heightCm: HeightCm.optional(),
  course: CourseId.optional(),
  relationshipStyle: RelationshipStyle.optional().describe(
    'Phase 16 (ADR 0052): present ONLY when the person chose to show it on their profile.',
  ),
  view: z
    .enum(['preview', 'full'])
    .optional()
    .describe(
      'Phase 20 (ADR 0080): `preview` = a private profile before a mutual match (first name, age, ' +
        'badge, college, one cover photo and the fields the owner chose). Absent = `full`.',
    ),
  lockedPhotos: z
    .int()
    .min(0)
    .max(5)
    .optional()
    .describe('Phase 20: how many photos unlock on a match (preview only).'),
  lockedDetails: z
    .boolean()
    .optional()
    .describe('Phase 20: some details are hidden until a match (preview only; never named).'),
});

/**
 * Why a card is in the deck (Phase 17, ADR 0059). One or two reasons, each built only from
 * things that are on BOTH people's cards. A reason never says that someone liked you, how likely
 * a like back is, anything learned from swipes, anything hidden or matching-only, a dealbreaker,
 * or that the card is an exploration slot. Clients turn a reason into a sentence.
 */
export const DeckReason = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('shared_interests'),
    interests: z.array(InterestId).min(1).max(2),
  }),
  z.strictObject({ kind: z.literal('same_looking_for'), value: LookingFor }),
  z.strictObject({
    kind: z.literal('shared_language'),
    languages: z.array(LanguageId).min(1).max(2),
  }),
  z.strictObject({ kind: z.literal('same_course'), course: CourseId }),
  z.strictObject({
    kind: z.literal('shared_lifestyle'),
    fields: z
      .array(z.enum(['drinking', 'smoking', 'workout', 'diet']))
      .min(1)
      .max(4),
  }),
  z.strictObject({ kind: z.literal('same_college') }),
  z.strictObject({ kind: z.literal('new_here') }),
  z.strictObject({ kind: z.literal('same_campus') }),
]);

/** A card in the deck: the profile card plus, additively, why it is there (Phase 17). */
export const DeckCard = ProfileCard.extend({
  why: z.array(DeckReason).max(2).optional(),
  visiting: z
    .boolean()
    .optional()
    .describe(
      'Phase 24 (ADR 0113): the person is visiting this cluster from their own college. ' +
        'Shown as "Visiting from <collegeShortName>". Never set on preview-only details.',
    ),
});

/** Graduation re-verification state of the signed-in user (Phase 15A, ADR 0038). */
export const Graduation = z.strictObject({
  gradYear: z.int().min(2000).max(2100).nullable(),
  status: z
    .enum(['ok', 'due_soon', 'lapsed', 'needs_grad_year', 'not_applicable'])
    .describe(
      '`needs_grad_year`: ask for it (nothing is hidden). `due_soon`: re-verify before `dueAt`. ' +
        '`lapsed`: the profile is hidden until re-verified. `not_applicable`: ID-verified accounts.',
    ),
  dueAt: Timestamp.nullable(),
});

/** A photo on the owner's own profile. */
export const OwnPhoto = z.strictObject({
  id: PhotoId,
  position: z.int().min(0).max(5),
  status: z.enum(['pending', 'approved', 'rejected']),
  urls: PhotoUrls.nullable().describe('Null until the photo is approved.'),
  faces: z
    .int()
    .min(0)
    .nullable()
    .optional()
    .describe(
      'Phase 33: faces the automatic check found on this photo; null when it did not count them. ' +
        'The main photo (position 0) should show exactly one.',
    ),
});

/** What the profile still needs before it can become active. */
export const ProfileRequirement = z.enum(['name', 'gender', 'interestedIn', 'photos']);

/** Phase 16: every requirement of an active profile (the legacy four plus the Profile v2 ones). */
export const ProfileRequirementV2 = z.enum([
  'privacy',
  'name',
  'gender',
  'interestedIn',
  'photos',
  'lookingFor',
  'bio',
  'interests',
  'prompts',
]);

/** Server-side onboarding state (Phase 16, ADR 0053). */
export const OnboardingState = z.strictObject({
  step: z.int().min(0).max(12),
  completedAt: Timestamp.nullable(),
});

/** The signed-in user's own profile. */
/**
 * The student's own profile status (Phase 24, ADR 0117). Computed on the server; every client
 * shows exactly this. `hidden.reason` is one of a few safe codes and never says who reported,
 * what for, or anything about a review.
 */
export const ProfileState = z.strictObject({
  status: z.enum(['pending', 'active', 'hidden', 'under_review']),
  completion: z.strictObject({
    percent: z
      .int()
      .min(0)
      .max(100)
      .describe('done ÷ total, rounded down. In-review photos do not count.'),
    done: z.int().min(0).max(9),
    total: z.literal(9),
    items: z
      .array(
        z.strictObject({
          key: z.enum([
            'name',
            'gender',
            'interestedIn',
            'photos',
            'lookingFor',
            'bio',
            'interests',
            'prompts',
            'privacy',
          ]),
          state: z.enum(['done', 'missing', 'in_review']),
          action: z.enum([
            'edit_name',
            'edit_basics',
            'add_photos',
            'edit_looking_for',
            'edit_bio',
            'edit_interests',
            'edit_prompts',
            'choose_privacy',
          ]),
          // Phase 33 (`onboarding.simple.v1`): false = optional for this profile (bio, prompts).
          required: z.literal(false).optional(),
        }),
      )
      .length(9),
    optional: z
      .array(
        z.strictObject({
          key: z.enum([
            'lifestyle',
            'languages',
            'course',
            'homeState',
            'heightCm',
            'relationshipStyle',
          ]),
          state: z.enum(['done', 'missing']),
        }),
      )
      .describe('Optional answers, shown separately; never part of the percentage.'),
  }),
  hidden: z
    .strictObject({
      reason: z.enum([
        'under_review',
        'complete_verification',
        'reverify_student',
        'choose_cover_photo',
        'update_profile',
        // Phase 30 (ADR 0140): face accounts only (app 1.1.0 and later).
        'use_own_main_photo',
      ]),
      action: z
        .enum([
          'open_verification',
          'open_reverification',
          'choose_cover_photo',
          'open_completion',
          'add_photos',
        ])
        .nullable(),
    })
    .nullable(),
  activatedAt: Timestamp.nullable(),
  showActivation: z
    .boolean()
    .describe('Show the one-time "Your profile is live" screen, then call markActivationSeen.'),
});

export const OwnProfile = z.strictObject({
  userId: PublicUserId,
  profileState: ProfileState.optional().describe('Phase 24 (ADR 0117).'),
  collegeFilter: z
    .enum(['my_college', 'all_colleges'])
    .optional()
    .describe('Phase 24 (ADR 0115): whom I see. Changed with putDiscoverySettings.'),
  collegeVisibility: z
    .enum(['my_college', 'all_colleges'])
    .optional()
    .describe('Phase 24 (ADR 0115): who can see me. Changed with putDiscoverySettings.'),
  status: z.enum(['pending', 'active', 'hidden']),
  name: z.string().min(1).max(50).nullable(),
  gender: Gender.nullable(),
  interestedIn: z.array(Gender).max(3),
  bio: z.string().max(500).nullable(),
  age: z.int().min(AGE.MIN).max(AGE.MAX),
  minAge: z.int().min(AGE.MIN).max(AGE.MAX),
  maxAge: z.int().min(AGE.MIN).max(AGE.MAX),
  photos: z.array(OwnPhoto).max(6),
  sections: z.array(SectionEntry),
  missing: z.array(ProfileRequirement).describe('Empty when the profile is complete.'),
  onlyMyCollege: z
    .boolean()
    .optional()
    .describe('Phase 15A: show me only to, and only show me, students of my college.'),
  graduation: Graduation.optional(),
  missingRequirements: z
    .array(ProfileRequirementV2)
    .optional()
    .describe(
      'Phase 16: everything an active profile needs that is still missing. `missing` keeps the legacy four.',
    ),
  lookingFor: LookingFor.nullable().optional(),
  relationshipStyle: RelationshipStyle.nullable().optional(),
  relationshipStyleVisibility: StyleVisibility.nullable().optional(),
  interests: StoredInterests.optional(),
  drinking: Drinking.nullable().optional(),
  smoking: Smoking.nullable().optional(),
  workout: Workout.nullable().optional(),
  diet: Diet.nullable().optional(),
  languages: z.array(z.int()).max(PROFILE_LIMITS.languagesMax).optional(),
  homeState: HomeState.nullable().optional(),
  heightCm: HeightCm.nullable().optional(),
  course: CourseId.nullable().optional(),
  dealbreakers: Dealbreakers.optional(),
  onboarding: OnboardingState.optional(),
  privacy: z
    .strictObject({
      mode: z.enum(['public', 'private']).nullable(),
      promptDue: z.boolean().describe('Show the one-time "who can see your profile" prompt.'),
    })
    .optional()
    .describe(
      'Phase 20 (ADR 0080): the short privacy state; details are `GET /v1/me/profile-privacy`.',
    ),
});

/**
 * A chat message. Identified by `(conversationId, seq)`; there is no separate message id.
 * Messages are only ever delivered to the two members of the conversation.
 */
export const Message = z.strictObject({
  conversationId: ConversationId,
  seq: Seq,
  clientMsgId: ClientMsgId,
  senderId: PublicUserId,
  kind: MessageKind,
  body: z.string().min(MESSAGE_BODY.MIN).max(MESSAGE_BODY.MAX),
  createdAt: Timestamp,
});
