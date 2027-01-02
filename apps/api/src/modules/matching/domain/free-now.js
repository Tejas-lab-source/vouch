// @ts-check

/** Contracts gender code for a woman (common/codes.js: WOMAN 0). */
export const WOMAN = 0;

/**
 * Phase 34 (Free now): may a person whose audience is `audience` see, and be waved at by,
 * someone of gender `otherGender`? Applied in both directions by the caller.
 * - `everyone`: anyone who passes the Discover rules.
 * - `women`: women only (an unknown gender never passes).
 * - `matches`: only people already matched with them.
 * @param {string} audience
 * @param {number | undefined} otherGender
 * @param {boolean} matched
 */
export function audienceAllows(audience, otherGender, matched) {
  if (audience === 'everyone') return true;
  if (audience === 'women') return otherGender === WOMAN;
  if (audience === 'matches') return matched;
  return false;
}
