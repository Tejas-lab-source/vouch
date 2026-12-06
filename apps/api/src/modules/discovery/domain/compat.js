// @ts-check

/**
 * Compatibility groups and dealbreakers (Phase 17, ADR 0059). A dealbreaker is a "must match"
 * the student chose (at most 3, only these four fields). It compares GROUPS, never exact values
 * where the exact value would be a proxy (diet), and it never excludes on an answer that says
 * nothing: not sure, prefer not, hidden or unanswered. Languages and home state are never used.
 */

/** @param {string | null | undefined} style */
export function styleGroup(style) {
  if (style === 'monogamy') return 'monogamy';
  if (
    style === 'ethical_non_monogamy' ||
    style === 'polyamory' ||
    style === 'relationship_anarchy' ||
    style === 'something_casual'
  ) {
    return 'non_monogamous';
  }
  return null; // not_sure, prefer_not_to_say, hidden (never published) or unanswered
}

/** @param {string | null | undefined} smoking */
export function smokingGroup(smoking) {
  if (smoking === 'never') return 'never';
  if (smoking === 'sometimes' || smoking === 'often') return 'smokes';
  return null; // prefer_not or unanswered
}

/**
 * @typedef {object} Features
 * @property {string | null} [lookingFor]
 * @property {string | null} [smoking]
 * @property {string | null} [diet]
 * @property {string | null} [relationshipStyle]
 * @property {readonly string[]} [dealbreakers]
 */

/**
 * The first of `owner`'s dealbreakers that `other` does not meet, or null.
 * @param {Features} owner
 * @param {Features} other
 * @returns {string | null}
 */
export function failedDealbreaker(owner, other) {
  for (const field of owner.dealbreakers ?? []) {
    if (field === 'looking_for') {
      if (owner.lookingFor && other.lookingFor && owner.lookingFor !== other.lookingFor)
        return field;
    } else if (field === 'smoking') {
      const a = smokingGroup(owner.smoking);
      const b = smokingGroup(other.smoking);
      if (a && b && a !== b) return field;
    } else if (field === 'diet') {
      const a = dietGroup(owner.diet);
      const b = dietGroup(other.diet);
      if (a && b && a !== b) return field;
    } else if (field === 'relationship_style') {
      const a = styleGroup(owner.relationshipStyle);
      const b = styleGroup(other.relationshipStyle);
      if (a && b && a !== b) return field;
    }
  }
  return null;
}

/**
 * True when either person's dealbreakers rule the other out (both directions).
 * @param {Features} a
 * @param {Features} b
 */
export const dealbreakerConflict = (a, b) =>
  failedDealbreaker(a, b) !== null || failedDealbreaker(b, a) !== null;

/**
 * Diet is compared by group only (ADR 0052): same mapping as `dietGroup` in the contracts,
 * repeated here because a domain file may not import packages.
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
