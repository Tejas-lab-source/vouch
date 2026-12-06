// @ts-check
import { dietGroup, styleGroup } from './compat.js';

/** Looking-for compatibility, 0 to 1 (ADR 0059). Either side unanswered: neutral. */
const NEAR = new Map([
  ['short_term|figuring_out', 0.5],
  ['long_term|figuring_out', 0.5],
  ['long_term|short_term', 0.25],
]);

/**
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
export function intentScore(a, b) {
  if (!a || !b) return 0.5;
  if (a === b) return 1;
  if (a === 'new_friends' || b === 'new_friends') return 0;
  return NEAR.get(`${a}|${b}`) ?? NEAR.get(`${b}|${a}`) ?? 0;
}

/**
 * Jaccard index of two interest lists.
 * @param {readonly number[] | undefined} a
 * @param {readonly number[] | undefined} b
 */
export function interestScore(a, b) {
  if (!a?.length || !b?.length) return 0;
  const left = new Set(a);
  let both = 0;
  for (const id of new Set(b)) if (left.has(id)) both += 1;
  return both / (left.size + new Set(b).size - both);
}

/** @param {readonly number[] | undefined} a @param {readonly number[] | undefined} b */
export function sharedItems(a, b) {
  const right = new Set(b ?? []);
  return (a ?? []).filter((id) => right.has(id));
}

/** Lifestyle fields compared, as [field, value → comparable]. Diet by group only (ADR 0052). */
const LIFESTYLE = /** @type {const} */ ([
  ['drinking', (/** @type {any} */ v) => (v && v !== 'prefer_not' ? v : null)],
  ['smoking', (/** @type {any} */ v) => (v && v !== 'prefer_not' ? v : null)],
  ['workout', (/** @type {any} */ v) => (v && v !== 'prefer_not' ? v : null)],
  ['diet', (/** @type {any} */ v) => dietGroup(v)],
]);

/**
 * Fields both answered (prefer-not ignored) that match; share of the answered ones, 0.5 when
 * nothing is comparable.
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @returns {{ score: number, fields: string[], answered: number }}
 */
export function lifestyleFit(a, b) {
  let answered = 0;
  /** @type {string[]} */
  const fields = [];
  for (const [field, norm] of LIFESTYLE) {
    // eslint-disable-next-line security/detect-object-injection -- fixed keys
    const x = norm(a[field]);
    // eslint-disable-next-line security/detect-object-injection -- fixed keys
    const y = norm(b[field]);
    if (x === null || y === null) continue;
    answered += 1;
    if (x === y) fields.push(field);
  }
  return { score: answered === 0 ? 0.5 : fields.length / answered, fields, answered };
}

/**
 * Lifestyle fields that are the SAME exact value on both cards (what a reason may name).
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 */
export function sameLifestyleFields(a, b) {
  return /** @type {('drinking' | 'smoking' | 'workout' | 'diet')[]} */ (
    ['drinking', 'smoking', 'workout', 'diet'].filter(
      // eslint-disable-next-line security/detect-object-injection -- fixed keys
      (field) => a[field] && a[field] !== 'prefer_not' && a[field] === b[field],
    )
  );
}

/** Shared language: light, 1 when at least one is shared. @param {readonly number[] | undefined} a @param {readonly number[] | undefined} b */
export const languageScore = (a, b) => (sharedItems(a, b).length > 0 ? 1 : 0);

/**
 * Relationship-style fit: same group 1, different 0, neutral when either is not published or
 * says nothing (hidden styles are never published, ADR 0052).
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
export function styleFit(a, b) {
  const x = styleGroup(a);
  const y = styleGroup(b);
  if (!x || !y) return 0.5;
  return x === y ? 1 : 0;
}

/**
 * Congestion: 1 up to `threshold` unanswered incoming likes, then falling as threshold/pending
 * and never below 0.2 (a down-weight, not a ban).
 * @param {number} pending
 * @param {number} threshold
 */
export function congestionScore(pending, threshold) {
  if (pending <= threshold) return 1;
  return Math.max(0.2, threshold / pending);
}
