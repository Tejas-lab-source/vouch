// @ts-check
import { describe, expect, it } from 'vitest';
import { SCAN_RULES, scanMessage } from '../../../src/modules/chat/domain/scan-rules.js';
import { judgeModeration } from '../../../src/modules/safety/domain/moderation.js';
import {
  alertsDue,
  categoryOf,
  falseReportStep,
  legacyReason,
  priorityOf,
  slaDueAt,
} from '../../../src/modules/safety/domain/reports.js';

const SLA = {
  nciiActionHours: 2,
  nciiAlertHours: 1,
  priorityReviewHours: 24,
  priorityAlertHours: [12, 20],
};
const T0 = new Date('2026-11-29T10:00:00Z');
const at = (/** @type {number} */ hours) => new Date(T0.getTime() + hours * 3600_000);

/** Phase 15A, Stage 4 (ADRs 0033–0035): the rules behind priority cases and chat scanning. */
describe('report categories and priority (ADR 0033)', () => {
  it('maps "they are using my photos" to impersonation, and underage to suspected_minor', () => {
    expect(categoryOf('fake_profile', { photosAreMine: true })).toBe('impersonation');
    expect(categoryOf('fake_profile')).toBe('fake_profile');
    expect(categoryOf('underage')).toBe('suspected_minor');
    expect(categoryOf('intimate_image')).toBe('intimate_image');
  });

  it('intimate images and impersonation are NCII; a minor is urgent; threats are priority', () => {
    expect(priorityOf('intimate_image')).toBe('ncii');
    expect(priorityOf('impersonation')).toBe('ncii');
    expect(priorityOf('suspected_minor')).toBe('urgent');
    for (const c of ['threat', 'blackmail_extortion', 'sexual_content', 'nudity']) {
      expect(priorityOf(c)).toBe('priority');
    }
    for (const c of ['spam', 'harassment', 'fake_profile', 'other']) {
      expect(priorityOf(c)).toBe('standard');
    }
  });

  it('keeps the Phase 10 reason for older clients', () => {
    expect(legacyReason('intimate_image')).toBe('inappropriate_content');
    expect(legacyReason('impersonation')).toBe('fake_profile');
    expect(legacyReason('spam')).toBe('spam');
  });

  it('NCII is due in 2 h, other priority cases in 24 h, the standard queue has no deadline', () => {
    expect(slaDueAt('ncii', T0, SLA)).toEqual(at(2));
    expect(slaDueAt('priority', T0, SLA)).toEqual(at(24));
    expect(slaDueAt('standard', T0, SLA)).toBeNull();
  });
});

describe('SLA alerts (owner: NCII at 1 h; 12/20 h no longer for NCII)', () => {
  const ncii = {
    priority: 'ncii',
    createdAt: T0,
    contentDisabledAt: T0,
    reviewedAt: null,
    alertsSent: /** @type {number[]} */ ([]),
  };

  it('alerts an unreviewed NCII case once at 1 h, never at 12 or 20 h', () => {
    expect(alertsDue(ncii, at(0.9), SLA)).toEqual([]);
    expect(alertsDue(ncii, at(1), SLA)).toEqual([1]);
    expect(alertsDue({ ...ncii, alertsSent: [1] }, at(21), SLA)).toEqual([]);
    expect(alertsDue({ ...ncii, reviewedAt: at(0.5) }, at(3), SLA)).toEqual([]);
  });

  it('alerts other priority cases at 12 and 20 h until reviewed', () => {
    const p = { ...ncii, priority: 'priority', contentDisabledAt: null };
    expect(alertsDue(p, at(11), SLA)).toEqual([]);
    expect(alertsDue(p, at(12), SLA)).toEqual([12]);
    expect(alertsDue({ ...p, alertsSent: [12] }, at(20), SLA)).toEqual([20]);
    expect(alertsDue({ ...p, reviewedAt: at(1) }, at(20), SLA)).toEqual([]);
    expect(alertsDue({ ...p, priority: 'standard' }, at(30), SLA)).toEqual([]);
  });
});

describe('wrongful reports (owner: a warning, then a rate limit)', () => {
  it('warns at the 2nd restore and limits at the 3rd', () => {
    const rules = { warnAfter: 2, limitAfter: 3 };
    expect(falseReportStep(1, rules)).toBe('none');
    expect(falseReportStep(2, rules)).toBe('warn');
    expect(falseReportStep(3, rules)).toBe('limit');
    expect(falseReportStep(9, rules)).toBe('limit');
  });
});

describe('chat-scanning rules (ADR 0034, versioned in code)', () => {
  const ids = (/** @type {string} */ text) => scanMessage(text).map((r) => r.id);

  it('every rule has a unique id, a version and a severity', () => {
    expect(new Set(SCAN_RULES.map((r) => r.id)).size).toBe(SCAN_RULES.length);
    for (const r of SCAN_RULES) {
      expect(r.id).toMatch(/^[a-z][a-z_]{1,39}$/);
      expect(r.version).toBeGreaterThanOrEqual(1);
      expect(['review', 'priority']).toContain(r.severity);
    }
  });

  it('flags money requests and UPI ids', () => {
    expect(ids('Can you send me some money for the cab?')).toContain('money_request');
    expect(ids('pay here: asha.k@okaxis')).toContain('money_request');
    expect(ids('my friend lent me money once')).not.toContain('money_request');
  });

  it('flags sextortion threats', () => {
    expect(ids('I will share your photos unless you pay')).toContain('sextortion');
    expect(ids('pay or I leak the video')).toContain('sextortion');
  });

  it('flags someone saying they are under 18', () => {
    expect(ids("I'm 15 lol")).toContain('minor_age');
    expect(ids('i am in class 10th')).toContain('minor_age');
    expect(ids('I am 21 and in final year')).not.toContain('minor_age');
  });

  it('flags threats of violence', () => {
    expect(ids("I'll find you")).toContain('threat');
    expect(ids('i will hurt u')).toContain('threat');
  });

  it('leaves ordinary messages alone', () => {
    for (const text of [
      'Hey! How was the exam?',
      'Want to get coffee near the library on Friday?',
      'Send me the photos from the trip!',
      'That movie was a killer',
    ]) {
      expect(ids(text), text).toEqual([]);
    }
  });

  it('handles long messages quickly (no catastrophic backtracking)', () => {
    const started = performance.now();
    scanMessage(`${'a '.repeat(2000)}i am`);
    scanMessage('1'.repeat(4000));
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('photos without a face (owner clarification 2)', () => {
  it('approves a photo with no face and no blocked labels: never rejected or held', () => {
    expect(
      judgeModeration(
        { labels: [], faces: [] },
        { rejectConfidence: 80, reviewConfidence: 50, minorAge: 18 },
      ),
    ).toEqual({ verdict: 'approve', reasons: [] });
  });
});

describe('grievance deadlines and profile links (ADR 0037)', async () => {
  const { grievanceDueAt, publicIdIn } =
    await import('../../../src/modules/safety/application/grievances.js');
  const S = { ackHours: 24, resolveDays: 7, takedownHours: 3, urgentHours: 36, nciiHours: 2 };
  const T = new Date('2026-11-29T10:00:00Z');
  const hours = (/** @type {string} */ kind) =>
    (grievanceDueAt(kind, T, S).getTime() - T.getTime()) / 3600_000;

  it('2 h for intimate images and impersonation, 3 h for an order, 36 h urgent, 7 days else', () => {
    expect(hours('intimate_image')).toBe(2);
    expect(hours('impersonation')).toBe(2);
    expect(hours('takedown_order')).toBe(3);
    expect(hours('urgent')).toBe(36);
    for (const kind of ['privacy', 'account', 'other']) expect(hours(kind)).toBe(7 * 24);
  });

  it('finds the public id in a profile link or a bare id, and nothing in free text', () => {
    expect(publicIdIn('https://vouch.example/u/aB3dE5fG7hJ9kL1mN3pQ5r')).toBe(
      'aB3dE5fG7hJ9kL1mN3pQ5r',
    );
    expect(publicIdIn('aB3dE5fG7hJ9kL1mN3pQ5r')).toBe('aB3dE5fG7hJ9kL1mN3pQ5r');
    expect(publicIdIn('https://vouch.example/u/aB3dE5fG7hJ9kL1mN3pQ5r?ref=share')).toBe(
      'aB3dE5fG7hJ9kL1mN3pQ5r',
    );
    expect(publicIdIn('her name is Asha')).toBeNull();
    expect(publicIdIn(undefined)).toBeNull();
  });
});
