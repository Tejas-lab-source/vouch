// @ts-check

/**
 * Ranking experiments (Phase 17, Stage 4, ADR 0062). Pure functions: which variant a student is
 * in, what a variant may change, and how a variant becomes ranker settings. A variant can change
 * ranking weights, the exploration rate and whether learning or collaborative filtering applies.
 * It can never touch a filter, a safety rule, a dealbreaker or the reciprocity rule.
 */

/** The weights a variant may set, and their allowed range. */
export const WEIGHT_KEYS = Object.freeze([
  'weightRecency',
  'weightCompleteness',
  'weightNewUser',
  'weightIntent',
  'weightInterests',
  'weightLifestyle',
  'weightLanguage',
  'weightStyle',
  'weightRelevance',
  'weightCf',
]);
export const MAX_WEIGHT = 2;
export const MAX_EXPLORATION = 0.3;
export const MIN_VARIANTS = 2;
export const MAX_VARIANTS = 4;

/**
 * @typedef {object} VariantConfig
 * @property {number} [weightRecency] @property {number} [weightCompleteness] @property {number} [weightNewUser]
 * @property {number} [weightIntent] @property {number} [weightInterests] @property {number} [weightLifestyle]
 * @property {number} [weightLanguage] @property {number} [weightStyle] @property {number} [weightRelevance]
 * @property {number} [weightCf]
 * @property {number} [explorationRate]  0 to 0.3.
 * @property {boolean} [learning]  `false` turns learned relevance off for this variant.
 * @property {boolean} [cf]  `false` turns collaborative filtering off for this variant.
 */

/**
 * @typedef {object} Variant
 * @property {string} key  Letters, digits and underscore; the first variant is always `control`.
 * @property {number} weight  Percent of students, 1 to 99; all variants add up to 100.
 * @property {VariantConfig} config  Empty for control: today's settings.
 */

const KEY = /^[a-z][a-z0-9_]{1,23}$/;
const CONFIG_KEYS = new Set([...WEIGHT_KEYS, 'explorationRate', 'learning', 'cf']);

/**
 * Checks a list of variants. Returns the first problem in plain words, or null when it is valid.
 * @param {readonly Variant[]} variants
 * @returns {string | null}
 */
export function variantsProblem(variants) {
  if (variants.length < MIN_VARIANTS || variants.length > MAX_VARIANTS)
    return `an experiment needs ${MIN_VARIANTS} to ${MAX_VARIANTS} variants`;
  if (variants[0]?.key !== 'control') return 'the first variant must be named control';
  if (Object.keys(variants[0].config).length > 0) return 'control uses the current settings';
  if (new Set(variants.map((v) => v.key)).size !== variants.length)
    return 'variant keys must be different';
  let total = 0;
  for (const v of variants) {
    if (!KEY.test(v.key)) return `bad variant key ${v.key}`;
    if (!Number.isInteger(v.weight) || v.weight < 1 || v.weight > 99)
      return `weight of ${v.key} must be a whole number from 1 to 99`;
    total += v.weight;
    const problem = configProblem(v.config);
    if (problem) return `${v.key}: ${problem}`;
  }
  return total === 100 ? null : 'variant weights must add up to 100';
}

/** @param {Record<string, unknown>} config */
export function configProblem(config) {
  for (const [key, value] of Object.entries(config)) {
    if (!CONFIG_KEYS.has(key)) return `${key} cannot be changed by an experiment`;
    if (key === 'learning' || key === 'cf') {
      if (value !== false) return `${key} can only be set to false`;
    } else if (key === 'explorationRate') {
      if (typeof value !== 'number' || value < 0 || value > MAX_EXPLORATION)
        return `explorationRate must be 0 to ${MAX_EXPLORATION}`;
    } else if (typeof value !== 'number' || !(value >= 0 && value <= MAX_WEIGHT)) {
      return `${key} must be 0 to ${MAX_WEIGHT}`;
    }
  }
  return null;
}

/**
 * A stable bucket from 0 to 9999 for a student in one experiment: a 32-bit murmur-style hash of
 * `salt:userId`. The same student always gets the same bucket for the same salt.
 * @param {string} salt @param {string} userId
 */
export function bucketOf(salt, userId) {
  const text = `${salt}:${userId}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % 10_000;
}

/**
 * The variant for a bucket: weights are percent, so a variant with weight 30 takes 3,000 buckets.
 * @param {readonly Variant[]} variants @param {number} bucket
 */
export function pickVariant(variants, bucket) {
  let upTo = 0;
  for (const v of variants) {
    upTo += v.weight * 100;
    if (bucket < upTo) return v;
  }
  return /** @type {Variant} */ (variants.at(-1));
}

/**
 * The ranker settings a variant overrides (weights and exploration only); the build code reads
 * `learning` and `cf` itself.
 * @param {VariantConfig} config
 * @returns {Record<string, number>}
 */
export function rankerOverrides(config) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [key, value] of Object.entries(config)) {
    // eslint-disable-next-line security/detect-object-injection -- key checked against CONFIG_KEYS
    if (typeof value === 'number' && CONFIG_KEYS.has(key)) out[key] = value;
  }
  return out;
}
