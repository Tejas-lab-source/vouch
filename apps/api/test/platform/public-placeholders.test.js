// @ts-check
import { readFile } from 'node:fs/promises';
import { EnvSchema, FACE_SIGNUP_NOTICES } from '@vouch/contracts';
import { en } from '@vouch/i18n/all-english';
import { OPERATOR } from '@vouch/i18n/operator';
import { noticePlaceholders, placeholdersIn } from '@vouch/i18n/placeholders';
import {
  LATEST_PRIVACY_NOTICE,
  NOTICE_PLACEHOLDERS,
  privacyNotice,
} from '@vouch/i18n/privacy-notice';
import { describe, expect, it } from 'vitest';
import { hi } from '../../../../packages/i18n/src/hi.js';
import { renderLanding } from '../../../../scripts/landing-build.js';
import { createFaceSignupAvailability, faceNoticeReady } from '../../src/platform/face-signup.js';

/** @param {string} path */
const repoFile = (path) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed repository files
  readFile(new URL(`../../../../${path}`, import.meta.url), 'utf8');

/** The text a visitor can see or follow: style and script blocks are code, not text. */
const visible = (/** @type {string} */ html) =>
  html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');

/**
 * Phase 32 (owner): nothing public may show an unfilled placeholder: a bracketed field such as
 * `[Grievance officer name]` or a reserved `.example` address. Face sign-up stays unavailable
 * while its notice has one.
 */
describe('no placeholder in anything public (Phase 32)', () => {
  it('finds bracketed fields and .example addresses, not ordinary words', () => {
    const found = placeholdersIn(
      'Write to [grievance@vouch.example] or [LEGAL_RETENTION_DAYS] days; mail you@example.com.',
    );
    expect(found).toContain('[grievance@vouch.example]');
    expect(found).toContain('[LEGAL_RETENTION_DAYS]');
    expect(found).toContain('grievance@vouch.example');
    expect(found).toContain('you@example.com');
    expect(placeholdersIn('support@vouch.example')).toEqual(['support@vouch.example']);
    expect(placeholdersIn('see https://example.org/x')).toEqual(['https://example.org/x']);
    expect(
      placeholdersIn('for example, a photo; see https://vouchapp.store or someone@gmail.com.'),
    ).toEqual([]);
  });

  it('the notice in use (the server default) has none and names the operator', () => {
    const version = EnvSchema.shape.PRIVACY_NOTICE_VERSION.parse(undefined);
    expect(version).toBe(LATEST_PRIVACY_NOTICE);
    const notice = /** @type {import('@vouch/i18n/privacy-notice').PrivacyNotice} */ (
      privacyNotice(version)
    );
    expect(noticePlaceholders(notice)).toEqual([]);
    const text = JSON.stringify(notice);
    expect(text).toContain(OPERATOR.name);
    expect(text).toContain(OPERATOR.address);
    expect(text).toContain(OPERATOR.email);
    expect(text).toContain(`${OPERATOR.legalRetentionDays} days after deletion`);
    expect(notice.status).toBe('draft');
  });

  it('every notice face sign-up can run under has none', () => {
    for (const version of FACE_SIGNUP_NOTICES) {
      const notice = /** @type {any} */ (privacyNotice(version));
      expect(noticePlaceholders(notice), version).toEqual([]);
      expect(faceNoticeReady(version)).toBe(true);
    }
  });

  it('older notices stay exactly as members agreed to them (consent records)', () => {
    const old = JSON.stringify(privacyNotice('2026-12-draft-4'));
    expect(old).toContain(NOTICE_PLACEHOLDERS.grievanceOfficer);
    expect(old).toContain('[LEGAL_RETENTION_DAYS]');
    expect(old).not.toContain(OPERATOR.email);
  });

  it('face sign-up is unavailable while its notice has a placeholder', async () => {
    const version = FACE_SIGNUP_NOTICES[0];
    const real = /** @type {any} */ (privacyNotice(version));
    const unfilled = {
      ...real,
      sections: [{ heading: 'Contact', paragraphs: ['Write to [grievance@vouch.example].'] }],
    };
    expect(faceNoticeReady(version, () => unfilled)).toBe(false);
    expect(faceNoticeReady(version, () => null)).toBe(false);
    expect(faceNoticeReady('2026-12-draft-4')).toBe(false);
    // With everything else ready, only the notice block remains when the notice is not ready.
    const availability = createFaceSignupAvailability({
      config: /** @type {any} */ ({
        FACE_SIGNUP_ENABLED: true,
        FACE_PROVIDER: 'rekognition',
        SMS_PROVIDER: 'off',
        FACE_SIGNUP_PHONE_REQUIRED: false,
        APP_MIN_SUPPORTED_VERSION: '1.1.0',
        PRIVACY_NOTICE_VERSION: '2026-12-draft-4',
      }),
      flags: undefined,
    });
    expect((await availability()).blocks).toEqual(['privacy_notice']);
  });

  it('English and Hindi strings have none', () => {
    for (const [name, strings] of /** @type {const} */ ([
      ['en', en],
      ['hi', hi],
    ]))
      for (const [key, value] of Object.entries(strings))
        expect(placeholdersIn(String(value)), `${name} ${key}`).toEqual([]);
  });

  it('the web, admin and landing pages have none', async () => {
    for (const page of ['apps/web/index.html', 'apps/admin/index.html'])
      expect(placeholdersIn(visible(await repoFile(page))), page).toEqual([]);
    const landing = renderLanding(await repoFile('apps/landing/index.html'), {
      SITE_URL: 'https://vouchapp.store/',
      WEB_URL: 'https://app.vouchapp.store',
      GRIEVANCE_EMAIL: OPERATOR.email,
    });
    expect(placeholdersIn(visible(landing))).toEqual([]);
    expect(landing).toContain(`mailto:${OPERATOR.email}`);
  });

  it('operator details live in one place and match the server defaults', () => {
    for (const value of Object.values(OPERATOR)) expect(placeholdersIn(String(value))).toEqual([]);
    expect(EnvSchema.shape.SUPPORT_EMAIL.parse(undefined)).toBe(OPERATOR.email);
    expect(EnvSchema.shape.LEGAL_RETENTION_DAYS.parse(undefined)).toBe(OPERATOR.legalRetentionDays);
  });
});
