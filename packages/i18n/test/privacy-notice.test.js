// @ts-check
import { EnvSchema } from '@vouch/contracts';
import { describe, expect, it } from 'vitest';
import { LATEST_PRIVACY_NOTICE, PRIVACY_NOTICES, privacyNotice } from '../src/privacy-notice.js';

describe('privacy notice (Phase 14)', () => {
  it("the server's default notice version is one the clients ship", () => {
    const version = EnvSchema.shape.PRIVACY_NOTICE_VERSION.parse(undefined);
    expect(PRIVACY_NOTICES.has(version)).toBe(true);
    expect(version).toBe(LATEST_PRIVACY_NOTICE);
  });

  it('covers what the DPDP notice must say, and is marked draft until legal review', () => {
    const notice = /** @type {import('../src/privacy-notice.js').PrivacyNotice} */ (
      privacyNotice(LATEST_PRIVACY_NOTICE)
    );
    const headings = notice.sections.map((s) => s.heading);
    for (const required of [
      'What we collect',
      'Why we use it',
      'Your consent',
      'How long we keep it',
      'Your rights',
    ]) {
      expect(headings).toContain(required);
    }
    const text = JSON.stringify(notice);
    expect(text).toContain('Data Protection Board');
    expect(text).toMatch(/grievance/i);
    expect(notice.status).toBe('draft');
  });

  it('an unknown version has no text (the app must be updated)', () => {
    expect(privacyNotice('1999-01')).toBeNull();
    expect(privacyNotice(undefined)).toBeNull();
  });
});

describe('privacy notice 2026-12-draft (Phase 15A)', () => {
  const notice = /** @type {import('../src/privacy-notice.js').PrivacyNotice} */ (
    privacyNotice('2026-12-draft')
  );
  const text = JSON.stringify(notice);

  it('keeps the earlier version, so the text a student agreed to can be shown again', () => {
    expect(privacyNotice('2026-11-draft')?.version).toBe('2026-11-draft');
  });

  it('explains biometric data, its separate consent, withdrawal and the ban-time template', () => {
    const headings = notice.sections.map((s) => s.heading);
    expect(headings).toContain('Biometric data (the live face check)');
    expect(text).toContain('separate consent');
    expect(text).toContain('withdraw this consent');
    expect(text).toContain('kept while the ban lasts');
    expect(text).toContain('deleted when the ban ends or an appeal succeeds');
    expect(text).toContain('never compare your profile photos');
  });

  it('covers lawful disclosure, legal holds, grievances and the 2-hour NCII handling', () => {
    expect(text).toContain('Two administrators must approve');
    expect(text).toContain('legal hold');
    expect(text).toContain('within 24 hours');
    expect(text).toContain('within 2 hours');
  });
});

describe('shipped versions list (Phase 15B, ADR 0047)', () => {
  it('matches the notices this build ships', async () => {
    const { SHIPPED_PRIVACY_NOTICES } = await import('../src/privacy-notice-versions.js');
    expect([...SHIPPED_PRIVACY_NOTICES].sort()).toEqual([...PRIVACY_NOTICES.keys()].sort());
  });
});
