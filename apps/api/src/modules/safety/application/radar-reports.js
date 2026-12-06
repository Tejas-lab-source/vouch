// @ts-check
import { reporterWeight, scoreRadarReports } from '../domain/radar-reports.js';

const DAY_MS = 86_400_000;

/**
 * Radar reports feed the Radar restriction (Phase 18, Stage 4, ADRs 0069 and 0071). After a
 * report with context `radar` commits, the weighted score of the reports against that person
 * in the last `RADAR_AUTORESTRICT_DAYS` is looked at; when it reaches `RADAR_AUTORESTRICT_REPORTS`
 * the person's Radar is restricted automatically and the restriction waits in the admin review
 * queue. Reporters count by their standing (`safety.reporter_standing`); brigading (the burst
 * detector) never restricts.
 * @param {import('../ports.js').SafetyDeps & { settings: any }} deps
 * @param {{ autoRestrict: (input: any) => Promise<unknown> }} restrictions
 */
export function makeRadarReports(deps, restrictions) {
  const { read, clock } = deps;

  /**
   * @param {{ id: string, targetId: string }} report  The report just filed.
   * @param {{ allowAutoHide: boolean, eligible?: (ids: readonly string[]) => Promise<string[]> }} followUp
   */
  async function afterRadarReport(report, followUp) {
    if (!followUp.allowAutoHide) return null;
    const since = new Date(clock.now().getTime() - deps.settings.radarAutorestrictDays * DAY_MS);
    const recent = await read((/** @type {any} */ stores) =>
      stores.reports.recentRadarAgainst(report.targetId, since),
    );
    const eligibleIds = new Set(
      followUp.eligible
        ? await followUp.eligible(recent.map((/** @type {any} */ r) => r.reporterId))
        : recent.map((/** @type {any} */ r) => r.reporterId),
    );
    const weighted = [];
    for (const r of recent) {
      const standing = await read((/** @type {any} */ stores) =>
        stores.cases.standing(r.reporterId),
      );
      weighted.push({
        reportId: r.id,
        reporterId: r.reporterId,
        weight: reporterWeight({
          wrongfulReports: standing?.wrongfulReports ?? 0,
          eligible: eligibleIds.has(r.reporterId),
        }),
      });
    }
    const score = scoreRadarReports(weighted, deps.settings.radarAutorestrictReports);
    if (!score.reached) return null;
    return restrictions.autoRestrict({
      userId: report.targetId,
      feature: 'radar',
      trigger: 'reports',
      reason: 'Reported by several people on Radar.',
      reports: score.counted,
    });
  }

  return { afterRadarReport };
}
