// @ts-check

/**
 * The college rules of Phase 24 (ADR 0115): a viewer's college FILTER (who I want to see) and
 * a person's college VISIBILITY (who may see me). They replace the bilateral "only my college"
 * of Phase 15A. The candidate SQL applies the same rule; these helpers keep it true for every
 * other path (filters, the cold deck) and are the reference for tests.
 *
 * @typedef {'my_college' | 'all_colleges'} CollegeSetting
 * @typedef {{ collegeId?: string, collegeFilter?: CollegeSetting, collegeVisibility?: CollegeSetting, onlyMyCollege?: boolean, clusterId?: string, discoveryClusterId?: string | null }} CollegePerson
 */

/**
 * A person's visibility, falling back to the deprecated `onlyMyCollege` for a candidate built
 * by an older source.
 * @param {CollegePerson} person
 * @returns {CollegeSetting}
 */
export function visibilityOf(person) {
  if (person.collegeVisibility) return person.collegeVisibility;
  return person.onlyMyCollege ? 'my_college' : 'all_colleges';
}

/**
 * Whether the viewer sees only their own college. Locked on when their own visibility is
 * `my_college` (D14); otherwise their filter, which only applies in their home cluster.
 * @param {CollegePerson} viewer
 */
export function ownCollegeOnly(viewer) {
  if (visibilityOf(viewer) === 'my_college') return true;
  const filter = viewer.collegeFilter ?? (viewer.onlyMyCollege ? 'my_college' : 'all_colleges');
  const atHome = !viewer.discoveryClusterId || viewer.discoveryClusterId === viewer.clusterId;
  return filter === 'my_college' && atHome;
}

/**
 * Whether `candidate` may be shown to `viewer` under the college rules (both sides).
 * @param {CollegePerson} viewer @param {CollegePerson} candidate
 */
export function collegeAllowed(viewer, candidate) {
  if (candidate.collegeId === viewer.collegeId) return true;
  if (ownCollegeOnly(viewer)) return false;
  return visibilityOf(candidate) === 'all_colleges';
}
