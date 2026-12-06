// @ts-check

/**
 * The crowd rule (ADR 0064). Pure, so the privacy behaviour can be tested on its own.
 *
 * Input: the people eligible for ONE viewer, each with the band their cell centre falls in.
 * Output: the band to show for each. Bands only ever WIDEN, never narrow:
 * - a `very_close` person is shown as such only when at least `crowdMin` eligible people are
 *   `very_close` to this viewer; otherwise they are shown as `nearby`;
 * - if exactly one person is then in `nearby` (counting those just moved there), that person is
 *   shown as `around`.
 * The counts are used here and never leave this function: the response has no totals.
 * @template {{ band: 'very_close' | 'nearby' | 'around' }} T
 * @param {readonly T[]} people @param {number} crowdMin
 * @returns {T[]}
 */
export function applyCrowdRule(people, crowdMin) {
  const veryClose = people.filter((p) => p.band === 'very_close').length;
  const widened = people.map((p) =>
    p.band === 'very_close' && veryClose < crowdMin
      ? { ...p, band: /** @type {const} */ ('nearby') }
      : p,
  );
  const nearby = widened.filter((p) => p.band === 'nearby').length;
  return widened.map((p) =>
    p.band === 'nearby' && nearby === 1 ? { ...p, band: /** @type {const} */ ('around') } : p,
  );
}

/**
 * Speed between two accepted pings, in metres per second, forgiving of the accuracy of both
 * (ADR 0071): `max(0, distance − accuracy₁ − accuracy₂) / Δt`. Time is at least one second.
 * @param {number} distanceM Between the two cell centres.
 * @param {number} accuracyA @param {number} accuracyB @param {number} seconds
 */
export function speedMps(distanceM, accuracyA, accuracyB, seconds) {
  return Math.max(0, distanceM - accuracyA - accuracyB) / Math.max(1, seconds);
}
