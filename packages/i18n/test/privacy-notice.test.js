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

describe('privacy notice 2026-12-draft-3 (Phase 16)', () => {
  const notice = /** @type {import('../src/privacy-notice.js').PrivacyNotice} */ (
    privacyNotice('2026-12-draft-3')
  );
  const text = JSON.stringify(notice);

  it('is a draft, later versions follow it, and every earlier version is still shown', () => {
    expect(LATEST_PRIVACY_NOTICE).toBe('2026-12-draft-5');
    expect(notice.status).toBe('draft');
    for (const earlier of ['2026-11-draft', '2026-12-draft', '2026-12-draft-2']) {
      expect(privacyNotice(earlier)?.version).toBe(earlier);
    }
  });

  it('says what is recorded about the deck, for how long, and that it changes nothing today', () => {
    expect(text).toMatch(/likes and passes/);
    expect(text).toMatch(/never exact seconds|not exact seconds|time bucket/);
    expect(text).toMatch(/60 days/);
    expect(text).toMatch(/180 days/);
    expect(text).toMatch(/does not change your deck/);
    expect(text).toMatch(/never record what you write in a chat/);
  });

  it('names the new profile fields, and keeps every earlier section', () => {
    expect(text).toMatch(/relationship style/);
    expect(text).toMatch(/dealbreakers/);
    const earlier = /** @type {any} */ (privacyNotice('2026-12-draft-2'));
    for (const section of earlier.sections) {
      expect(notice.sections.map((s) => s.heading)).toContain(section.heading);
    }
  });
});

describe('privacy notice 2026-12-draft-4 (Phase 17)', () => {
  const notice = /** @type {import('../src/privacy-notice.js').PrivacyNotice} */ (
    privacyNotice('2026-12-draft-4')
  );
  const text = JSON.stringify(notice);

  it('is a draft, a later version follows it, and every earlier version is still shown', () => {
    expect(LATEST_PRIVACY_NOTICE).toBe('2026-12-draft-5');
    expect(notice.status).toBe('draft');
    for (const earlier of ['2026-11-draft', '2026-12-draft', '2026-12-draft-2', '2026-12-draft-3'])
      expect(privacyNotice(earlier)?.version).toBe(earlier);
  });

  it('describes personalised ranking, learning, the controls, the nightly model, tests and retention', () => {
    expect(text).toMatch(/Personalising your deck/);
    expect(text).toMatch(/likes and passes/);
    expect(text).toMatch(/Personalise my deck/);
    expect(text).toMatch(/Reset my recommendations/);
    expect(text).toMatch(/Why this person/);
    expect(text).toMatch(/Every night/);
    expect(text).toMatch(/test changes to the ranking/);
    expect(text).toMatch(/safety always wins over ranking/);
    expect(text).toMatch(/180 days/);
    expect(text).toMatch(/never about whom/);
  });

  it('no longer says the deck is not changed, and never promises a split by a protected trait', () => {
    expect(text).not.toMatch(/does not change your deck/);
    expect(text).toMatch(/never on religion, caste or skin tone/);
    expect(text).toMatch(/we never split by religion, caste, language, home state or diet/);
  });

  it('keeps every earlier section', () => {
    const earlier = /** @type {any} */ (privacyNotice('2026-12-draft-3'));
    for (const section of earlier.sections)
      expect(notice.sections.map((s) => s.heading)).toContain(section.heading);
  });
});

describe('privacy notice 2026-12-draft-5 (Phase 32, face sign-up)', () => {
  const notice = /** @type {import('../src/privacy-notice.js').PrivacyNotice} */ (
    privacyNotice('2026-12-draft-5')
  );
  const text = JSON.stringify(notice);

  it('is the default (Phase 32: the notice in use names the operator), still a draft', () => {
    expect(notice.status).toBe('draft');
    expect(LATEST_PRIVACY_NOTICE).toBe('2026-12-draft-5');
    for (const earlier of [
      '2026-11-draft',
      '2026-12-draft',
      '2026-12-draft-2',
      '2026-12-draft-3',
      '2026-12-draft-4',
    ])
      expect(privacyNotice(earlier)?.version).toBe(earlier);
    const earlier = /** @type {any} */ (privacyNotice('2026-12-draft-4'));
    for (const section of earlier.sections)
      expect(notice.sections.map((s) => s.heading)).toContain(section.heading);
  });

  it('covers face data, purpose, AWS as processor, the automated decision, review, retention, withdrawal and deletion', () => {
    expect(text).toMatch(/where Vouch offers it/);
    expect(text).toMatch(
      /separate consent to process your face data before any photo or camera step/,
    );
    expect(text).toMatch(/Amazon Web Services \(Mumbai\)/);
    expect(text).toMatch(/as our processor/);
    expect(text).toMatch(/Automated decision/);
    expect(text).toMatch(/never refuse an account automatically because of an age estimate/);
    expect(text).toMatch(/trained moderator looks at it and decides/);
    expect(text).toMatch(/withdraw your face consent/);
    expect(text).toMatch(/Deleting your account deletes all of your face data/);
    expect(text).toMatch(/do not ask for your mobile number/);
    expect(text).toMatch(/Face-verified members and what others see/);
  });

  it('never says a face check proves someone is a student', () => {
    expect(text).toMatch(/does not show that you are a student/);
    expect(text).not.toMatch(
      /face check (proves|confirms|shows) (that )?(you are|they are) a student/i,
    );
    expect(text).toMatch(/only for people aged 18 or over/);
    expect(text).not.toMatch(/only for students aged 18/);
  });

  it('never says the face check confirmed or checked that someone is an adult (age is only estimated)', () => {
    expect(text).toMatch(/an estimate only, not proof of age/);
    expect(text).toMatch(/not proof of their age/);
    expect(text).not.toMatch(
      /(checked|confirmed?|verif(y|ied)) (that )?(you are|they are|someone is) (a real )?adult/i,
    );
    expect(text).not.toMatch(/real adult/i);
  });
});
