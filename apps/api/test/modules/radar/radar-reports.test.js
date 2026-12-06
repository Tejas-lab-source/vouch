// @ts-check
import { describe, expect, it } from 'vitest';
import { makeRadarReports } from '../../../src/modules/safety/application/radar-reports.js';
import {
  reporterWeight,
  scoreRadarReports,
} from '../../../src/modules/safety/domain/radar-reports.js';

describe('radar report weights (Phase 18, Stage 4)', () => {
  it('weights fall with wrongful reports and are zero for ineligible reporters', () => {
    expect(reporterWeight({ wrongfulReports: 0, eligible: true })).toBe(1);
    expect(reporterWeight({ wrongfulReports: 1, eligible: true })).toBe(0.5);
    expect(reporterWeight({ wrongfulReports: 2, eligible: true })).toBe(0);
    expect(reporterWeight({ wrongfulReports: 9, eligible: true })).toBe(0);
    expect(reporterWeight({ wrongfulReports: 0, eligible: false })).toBe(0);
  });

  it('a reporter counts once (their latest report) and the total must reach the threshold', () => {
    const reports = [
      { reportId: 'a1', reporterId: 'a', weight: 1 },
      { reportId: 'a2', reporterId: 'a', weight: 1 },
      { reportId: 'b1', reporterId: 'b', weight: 0.5 },
      { reportId: 'c1', reporterId: 'c', weight: 0 },
    ];
    const score = scoreRadarReports(reports, 3);
    expect(score.total).toBe(1.5);
    expect(score.reached).toBe(false);
    expect(score.counted.map((r) => r.reportId)).toEqual(['a2', 'b1']);
    expect(
      scoreRadarReports([...reports, { reportId: 'd1', reporterId: 'd', weight: 1.5 }], 3).reached,
    ).toBe(true);
  });

  it('brigading (the burst detector) never restricts, whatever the score', async () => {
    /** @type {unknown[]} */
    const restricted = [];
    const reports = makeRadarReports(
      /** @type {any} */ ({
        clock: { now: () => new Date() },
        settings: { radarAutorestrictDays: 7, radarAutorestrictReports: 1 },
        read: async () => [{ id: 'r1', reporterId: 'x' }],
      }),
      { autoRestrict: async (input) => void restricted.push(input) },
    );
    await reports.afterRadarReport({ id: 'r1', targetId: 't' }, { allowAutoHide: false });
    expect(restricted).toHaveLength(0);
  });
});
