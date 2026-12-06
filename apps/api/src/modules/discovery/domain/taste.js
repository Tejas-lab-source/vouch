// @ts-check
import { dietGroup } from './compat.js';

/**
 * Learning from swipes (Phase 17, Stage 2, ADR 0060). Pure functions: which features a card
 * has, how much a like counts, the taste weights, and the two like-probabilities that make up
 * relevance. Nothing here reads or writes anything.
 */

/** The counter that holds the totals (shown = impressions, liked = likes). */
export const TOTAL = '_';
/** The counter that holds the number of swipes (shown = swipes). */
export const SWIPES = '#';
/** Likes are counted in hundredths, so a selective swiper's like can count less than one. */
export const SCALE = 100;
/** The compact summary keeps this many features (the strongest by absolute weight). */
export const SUMMARY_SIZE = 32;
/** A feature needs this many impressions before it can show in a summary. */
export const MIN_SHOWN = 3;
/** The window of recent swipes the selectivity weighting looks at. */
export const SELECTIVITY_WINDOW = 100;
/** Fewer swipes than this in the window and a like always counts in full. */
export const SELECTIVITY_MIN = 20;

/**
 * @typedef {object} Featured
 * @property {readonly number[]} [interests]
 * @property {string | null} [lookingFor]
 * @property {string | null} [drinking]
 * @property {string | null} [smoking]
 * @property {string | null} [workout]
 * @property {string | null} [diet]
 * @property {number | null} [course]
 */

/**
 * The features of a card that learning counts: each interest, what they look for, each lifestyle
 * answer, the diet group and the course. Never a language, home state, college, gender or age.
 * Hidden or matching-only fields are not in `Featured` at all; `prefer_not` is not a feature.
 * @param {Featured} card
 * @returns {string[]}
 */
export function featuresOf(card) {
  /** @type {string[]} */
  const out = [];
  for (const id of card.interests ?? []) out.push(`i:${id}`);
  if (card.lookingFor) out.push(`lf:${card.lookingFor}`);
  for (const [field, value] of /** @type {[string, string | null | undefined][]} */ ([
    ['drinking', card.drinking],
    ['smoking', card.smoking],
    ['workout', card.workout],
  ])) {
    if (value && value !== 'prefer_not') out.push(`ls:${field}:${value}`);
  }
  const group = dietGroup(card.diet);
  if (group) out.push(`dg:${group}`);
  if (card.course) out.push(`c:${card.course}`);
  return out;
}

/**
 * How much one like counts, in hundredths: 100 for most students, less for one who likes almost
 * everyone (a like from them says little). Above the threshold it falls in proportion, down to 0
 * at a like rate of 1.
 * @param {number} likeRate  Likes over the last swipes in the window, 0..1.
 * @param {number} swipesInWindow
 * @param {number} threshold
 */
export function likeWeight(likeRate, swipesInWindow, threshold) {
  if (swipesInWindow < SELECTIVITY_MIN || likeRate <= threshold) return SCALE;
  return Math.max(0, Math.round((SCALE * (1 - likeRate)) / (1 - threshold)));
}

/**
 * A feature's taste: its smoothed like rate minus the student's overall like rate, so it is
 * positive for what they like more than usual.
 * @param {number} shown
 * @param {number} likedScaled  Likes in hundredths.
 * @param {number} overall  The student's overall like rate, 0..1.
 */
export function tasteOf(shown, likedScaled, overall) {
  return (likedScaled / SCALE + 1) / (shown + 2) - overall;
}

/**
 * @typedef {object} Summary
 * @property {number} n  Swipes seen.
 * @property {number} o  Overall like rate, 0..1.
 * @property {Record<string, number>} w  Feature → taste weight (the strongest 32).
 */

/**
 * Builds the compact summary from a student's counters.
 * @param {ReadonlyMap<string, { shown: number, liked: number }>} counters
 * @returns {Summary}
 */
export function summarise(counters) {
  const total = counters.get(TOTAL);
  const swipes = counters.get(SWIPES)?.shown ?? 0;
  const overall = total && total.shown > 0 ? Math.min(1, total.liked / SCALE / total.shown) : 0;
  const weights = [...counters]
    .filter(([feature, c]) => feature !== TOTAL && feature !== SWIPES && c.shown >= MIN_SHOWN)
    .map(
      ([feature, c]) =>
        /** @type {[string, number]} */ ([feature, tasteOf(c.shown, c.liked, overall)]),
    )
    .filter(([, w]) => Math.abs(w) >= 0.005)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, SUMMARY_SIZE);
  return {
    n: swipes,
    o: Math.round(overall * 1000) / 1000,
    w: Object.fromEntries(weights.map(([f, w]) => [f, Math.round(w * 1000) / 1000])),
  };
}

const clamp01 = (/** @type {number} */ x) => Math.min(1, Math.max(0, x));

/**
 * The chance a student likes a card: their overall like rate plus the average taste over the
 * card's features (a feature the summary does not know counts as 0).
 * @param {Summary} summary
 * @param {readonly string[]} features
 */
export function likeChance(summary, features) {
  if (features.length === 0) return clamp01(summary.o);
  const weights = new Map(Object.entries(summary.w));
  let sum = 0;
  for (const f of features) sum += weights.get(f) ?? 0;
  return clamp01(summary.o + sum / features.length);
}

/**
 * Learned relevance: sqrt(P(viewer likes) × P(candidate likes back)). Null unless both have
 * enough swipes; the caller then keeps the profile score (R3).
 * @param {{ viewer: Summary | null, candidate: Summary | null, viewerFeatures: readonly string[], candidateFeatures: readonly string[], minSwipes: number }} input
 * @returns {{ relevance: number, taste: number, reciprocity: number } | null}
 */
export function relevanceOf({ viewer, candidate, viewerFeatures, candidateFeatures, minSwipes }) {
  if (!viewer || !candidate || viewer.n < minSwipes || candidate.n < minSwipes) return null;
  const taste = likeChance(viewer, candidateFeatures);
  const reciprocity = likeChance(candidate, viewerFeatures);
  return { relevance: Math.sqrt(taste * reciprocity), taste, reciprocity };
}

/**
 * The student's taste in plain words, for their data export: the strongest likes and dislikes,
 * by name, never a number. `label` turns a feature into words (null drops it).
 * @param {Summary | null} summary
 * @param {(feature: string) => string | null} label
 */
export function tasteInWords(summary, label) {
  if (!summary || summary.n === 0)
    return { swipes: 0, likesMoreThanUsual: [], likesLessThanUsual: [] };
  const named = Object.entries(summary.w).flatMap(([feature, w]) => {
    const text = label(feature);
    return text ? [{ text, w }] : [];
  });
  return {
    swipes: summary.n,
    likesMoreThanUsual: named.filter((x) => x.w > 0).map((x) => x.text),
    likesLessThanUsual: named.filter((x) => x.w < 0).map((x) => x.text),
  };
}
