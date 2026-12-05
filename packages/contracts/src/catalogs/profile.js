// @ts-check
import { z } from 'zod';

/**
 * Profile v2 catalogs (Phase 16, ADR 0049). Ids are stable numbers that are never reused:
 * an entry that is removed later stays listed as `retired` so old rows remain valid and only
 * the pickers hide it. Labels live in `@vouch/i18n` (`catalogLabel`), keyed by these ids.
 * Pure data and zod only, like the rest of this package.
 */

/** Bump when an entry is added or retired. Clients cache the catalog by this number. */
export const PROFILE_CATALOG_VERSION = 1;

/** Limits the use cases, the contract and the clients share. */
export const PROFILE_LIMITS = Object.freeze({
  bioMin: 30,
  bioMax: 500,
  interestsMin: 3,
  interestsMax: 10,
  languagesMax: 5,
  promptsMin: 1,
  promptsMax: 3,
  promptAnswerMin: 10,
  promptAnswerMax: 200,
  heightMin: 130,
  heightMax: 220,
  dealbreakersMax: 3,
});

// --- enums (stored as text codes) ------------------------------------------------------

export const LOOKING_FOR = Object.freeze([
  'long_term',
  'short_term',
  'figuring_out',
  'new_friends',
]);
export const RELATIONSHIP_STYLES = Object.freeze([
  'monogamy',
  'ethical_non_monogamy',
  'polyamory',
  'relationship_anarchy',
  'something_casual',
  'not_sure',
  'prefer_not_to_say',
]);
/** Who may see a relationship style (ADR 0052). */
export const STYLE_VISIBILITY = Object.freeze(['profile', 'matching_only', 'hidden']);
export const DRINKING = Object.freeze(['never', 'sometimes', 'often', 'prefer_not']);
export const SMOKING = Object.freeze(['never', 'sometimes', 'often', 'prefer_not']);
export const WORKOUT = Object.freeze(['never', 'sometimes', 'often']);
export const DIET = Object.freeze([
  'vegetarian',
  'eggetarian',
  'non_vegetarian',
  'vegan',
  'jain',
  'prefer_not',
]);
/** Fields that may be marked a dealbreaker. Languages and home state never can (ADR 0052). */
export const DEALBREAKER_FIELDS = Object.freeze([
  'looking_for',
  'relationship_style',
  'smoking',
  'diet',
]);

export const LookingFor = z.enum(LOOKING_FOR);
export const RelationshipStyle = z.enum(RELATIONSHIP_STYLES);
export const StyleVisibility = z.enum(STYLE_VISIBILITY);
export const Drinking = z.enum(DRINKING);
export const Smoking = z.enum(SMOKING);
export const Workout = z.enum(WORKOUT);
export const Diet = z.enum(DIET);
export const Dealbreaker = z.enum(DEALBREAKER_FIELDS);

/**
 * Diet is only ever compared by group (ADR 0052, owner decision D3): the vegetarian group
 * (vegetarian, eggetarian, vegan, jain) against `non_vegetarian`. `prefer_not` has no group,
 * so it never matches or excludes anyone. Exact values are never a filter.
 * @param {string | null | undefined} diet
 * @returns {'vegetarian_group' | 'non_vegetarian' | null}
 */
export function dietGroup(diet) {
  if (diet === 'non_vegetarian') return 'non_vegetarian';
  if (diet === 'vegetarian' || diet === 'eggetarian' || diet === 'vegan' || diet === 'jain') {
    return 'vegetarian_group';
  }
  return null;
}

// --- interests (104 tags in 11 groups; id = group × 100 + n) -------------------------------

/** @typedef {{ id: number, key: string, interests: readonly { id: number, retired?: true }[] }} InterestGroup */

/** @param {number} group @param {number} count */
const ids = (group, count) =>
  Object.freeze(
    Array.from({ length: count }, (_, i) => Object.freeze({ id: group * 100 + i + 1 })),
  );

/** @type {readonly InterestGroup[]} */
export const INTEREST_GROUPS = Object.freeze([
  { id: 1, key: 'music', interests: ids(1, 10) },
  { id: 2, key: 'sports_fitness', interests: ids(2, 10) },
  { id: 3, key: 'food_drink', interests: ids(3, 10) },
  { id: 4, key: 'travel_outdoors', interests: ids(4, 10) },
  { id: 5, key: 'gaming', interests: ids(5, 10) },
  { id: 6, key: 'arts_creativity', interests: ids(6, 10) },
  { id: 7, key: 'tech_learning', interests: ids(7, 10) },
  { id: 8, key: 'entertainment', interests: ids(8, 10) },
  { id: 9, key: 'causes_community', interests: ids(9, 10) },
  { id: 10, key: 'campus_life', interests: ids(10, 10) },
  { id: 11, key: 'pets_everyday', interests: ids(11, 4) },
]);

/** Every interest id ever defined, retired ones included (old rows stay valid). */
export const ALL_INTEREST_IDS = Object.freeze(
  new Set(INTEREST_GROUPS.flatMap((g) => g.interests.map((i) => i.id))),
);
/** Ids a person may pick today. */
export const PICKABLE_INTEREST_IDS = Object.freeze(
  new Set(INTEREST_GROUPS.flatMap((g) => g.interests.filter((i) => !i.retired).map((i) => i.id))),
);

// --- prompts (30), courses (26), languages (26), states and UTs (36) -----------------------

/** Prompt ids 1–30. Text is in i18n; a prompt answer stores only the id. */
export const PROMPT_IDS = Object.freeze(Array.from({ length: 30 }, (_, i) => i + 1));

/** Course groups and ids (ADR 0049). Free text is never accepted. */
export const COURSE_GROUPS = Object.freeze([
  { key: 'engineering', courses: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]) },
  { key: 'sciences', courses: Object.freeze([9, 10, 11, 12, 13]) },
  { key: 'commerce', courses: Object.freeze([14, 15, 16]) },
  { key: 'arts', courses: Object.freeze([17, 18, 19, 20, 21]) },
  { key: 'other_fields', courses: Object.freeze([22, 23, 24, 25, 26]) },
]);
export const COURSE_IDS = Object.freeze(COURSE_GROUPS.flatMap((g) => [...g.courses]));

/** Language ids 1–26 (English first, then the 22 scheduled languages and a few common others). */
export const LANGUAGE_IDS = Object.freeze(Array.from({ length: 26 }, (_, i) => i + 1));

/** ISO 3166-2:IN codes of the 28 states and 8 union territories. */
export const STATE_CODES = Object.freeze([
  'IN-AP',
  'IN-AR',
  'IN-AS',
  'IN-BR',
  'IN-CG',
  'IN-GA',
  'IN-GJ',
  'IN-HR',
  'IN-HP',
  'IN-JH',
  'IN-KA',
  'IN-KL',
  'IN-MP',
  'IN-MH',
  'IN-MN',
  'IN-ML',
  'IN-MZ',
  'IN-NL',
  'IN-OD',
  'IN-PB',
  'IN-RJ',
  'IN-SK',
  'IN-TN',
  'IN-TS',
  'IN-TR',
  'IN-UP',
  'IN-UK',
  'IN-WB',
  'IN-AN',
  'IN-CH',
  'IN-DH',
  'IN-DL',
  'IN-JK',
  'IN-LA',
  'IN-LD',
  'IN-PY',
]);

// --- zod schemas the contracts reuse -------------------------------------------------------

const distinct = (/** @type {readonly unknown[]} */ list) => new Set(list).size === list.length;

export const InterestId = z
  .int()
  .refine((id) => PICKABLE_INTEREST_IDS.has(id), 'unknown interest id');
export const Interests = z
  .array(InterestId)
  .min(PROFILE_LIMITS.interestsMin)
  .max(PROFILE_LIMITS.interestsMax)
  .refine(distinct, 'interests must not repeat');

/** Responses accept retired ids too (old rows stay valid); requests use `Interests`. */
export const StoredInterests = z
  .array(z.int().refine((id) => ALL_INTEREST_IDS.has(id), 'unknown interest id'))
  .max(PROFILE_LIMITS.interestsMax);

export const LanguageId = z.int().refine((id) => LANGUAGE_IDS.includes(id), 'unknown language id');
export const Languages = z
  .array(LanguageId)
  .max(PROFILE_LIMITS.languagesMax)
  .refine(distinct, 'languages must not repeat');

export const HomeState = z.enum(/** @type {[string, ...string[]]} */ ([...STATE_CODES]));
export const CourseId = z.int().refine((id) => COURSE_IDS.includes(id), 'unknown course id');
export const HeightCm = z.int().min(PROFILE_LIMITS.heightMin).max(PROFILE_LIMITS.heightMax);
export const PromptId = z.int().refine((id) => PROMPT_IDS.includes(id), 'unknown prompt id');
export const Dealbreakers = z
  .array(Dealbreaker)
  .max(PROFILE_LIMITS.dealbreakersMax)
  .refine(distinct, 'dealbreakers must not repeat');

/** The catalog document `GET /v1/catalogs/profile` returns. */
export const ProfileCatalog = z.strictObject({
  version: z.int().min(1),
  limits: z.record(z.string(), z.int()),
  lookingFor: z.array(z.string()),
  relationshipStyles: z.array(z.string()),
  styleVisibility: z.array(z.string()),
  drinking: z.array(z.string()),
  smoking: z.array(z.string()),
  workout: z.array(z.string()),
  diet: z.array(z.string()),
  dealbreakerFields: z.array(z.string()),
  interestGroups: z.array(
    z.strictObject({
      id: z.int(),
      key: z.string(),
      interests: z.array(z.strictObject({ id: z.int(), retired: z.boolean().optional() })),
    }),
  ),
  promptIds: z.array(z.int()),
  courseGroups: z.array(z.strictObject({ key: z.string(), courses: z.array(z.int()) })),
  languageIds: z.array(z.int()),
  states: z.array(z.string()),
});

/** The catalog as served (plain data, no functions). */
export function profileCatalogDocument() {
  return {
    version: PROFILE_CATALOG_VERSION,
    limits: { ...PROFILE_LIMITS },
    lookingFor: [...LOOKING_FOR],
    relationshipStyles: [...RELATIONSHIP_STYLES],
    styleVisibility: [...STYLE_VISIBILITY],
    drinking: [...DRINKING],
    smoking: [...SMOKING],
    workout: [...WORKOUT],
    diet: [...DIET],
    dealbreakerFields: [...DEALBREAKER_FIELDS],
    interestGroups: INTEREST_GROUPS.map((g) => ({
      id: g.id,
      key: g.key,
      interests: g.interests.map((i) => ({ id: i.id, ...(i.retired ? { retired: true } : {}) })),
    })),
    promptIds: [...PROMPT_IDS],
    courseGroups: COURSE_GROUPS.map((g) => ({ key: g.key, courses: [...g.courses] })),
    languageIds: [...LANGUAGE_IDS],
    states: [...STATE_CODES],
  };
}

/**
 * Data of the `prompts` section (the first real section type, ADR 0050): 1–3 answered prompts,
 * each prompt at most once. The answer text rules (no links or phone numbers) run in the
 * profiles use case, because they need the shared text rules of `@vouch/domain`.
 */
export const PromptsSectionData = z.strictObject({
  items: z
    .array(
      z.strictObject({
        promptId: PromptId,
        answer: z
          .string()
          .trim()
          .min(PROFILE_LIMITS.promptAnswerMin)
          .max(PROFILE_LIMITS.promptAnswerMax),
      }),
    )
    .min(PROFILE_LIMITS.promptsMin)
    .max(PROFILE_LIMITS.promptsMax)
    .refine((items) => distinct(items.map((i) => i.promptId)), 'each prompt can be answered once'),
});
export const PROMPTS_SECTION = Object.freeze({ type: 'prompts', schemaVersion: 1 });
