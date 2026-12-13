// @ts-check

/**
 * Phase 26, stage A: a student's campus. The college always comes from the verified email domain
 * (or the reviewed ID card), never from a free choice; the campus is chosen once only when the
 * college has several, and changed later only through a staff-approved request.
 */

/**
 * @typedef {{ id: string, name: string, slug: string }} Campus
 */

/**
 * The campus that applies to a student: the stored one if it belongs to the college; otherwise
 * the only campus of a one-campus college; otherwise none (the student must pick).
 * @param {{ campusId: string | null | undefined, campuses: readonly Campus[] }} input
 * @returns {{ campus: Campus | null, needsCampus: boolean }}
 */
export function resolveCampus({ campusId, campuses }) {
  const stored = campusId ? (campuses.find((c) => c.id === campusId) ?? null) : null;
  const campus = stored ?? (campuses.length === 1 ? (campuses[0] ?? null) : null);
  return { campus, needsCampus: campus === null && campuses.length > 1 };
}

/**
 * Whether the student may set the campus directly (the first choice only).
 * @param {{ campusId: string | null | undefined, campuses: readonly Campus[] }} input
 */
export const mayChooseCampus = (input) => resolveCampus(input).needsCampus;

/**
 * The short label of the nav chip: "JIIT Noida · Sector 62", or the college alone when it has a
 * single campus.
 * @param {{ college: { name: string, shortName: string | null }, campus: Campus | null, campusCount: number }} input
 */
export function campusLabel({ college, campus, campusCount }) {
  const name = college.shortName ?? college.name;
  return campus && campusCount > 1 ? `${name} · ${campus.name}` : name;
}
