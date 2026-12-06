// @ts-check

/**
 * How much one reporter's Radar report counts (Phase 18, ADR 0069): a reporter with no wrongful
 * reports counts 1, each wrongful report takes off half, and a reporter who is limited or whose
 * account is too new counts nothing. Never negative.
 * @param {{ wrongfulReports: number, eligible: boolean }} reporter
 */
export const reporterWeight = ({ wrongfulReports, eligible }) =>
  eligible ? Math.max(0, 1 - 0.5 * wrongfulReports) : 0;

/**
 * The reports that make up a person's weighted score: one per reporter (the most recent), each
 * with its weight, and whether the total reaches the threshold.
 * @param {readonly { reportId: string, reporterId: string, weight: number }[]} reports  Oldest first.
 * @param {number} threshold
 */
export function scoreRadarReports(reports, threshold) {
  /** @type {Map<string, { reportId: string, weight: number }>} */
  const byReporter = new Map();
  for (const r of reports) byReporter.set(r.reporterId, { reportId: r.reportId, weight: r.weight });
  const counted = [...byReporter.values()].filter((r) => r.weight > 0);
  const total = counted.reduce((sum, r) => sum + r.weight, 0);
  return { total, reached: total >= threshold, counted };
}
