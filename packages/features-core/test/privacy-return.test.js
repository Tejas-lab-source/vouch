// @ts-check
import { describe, expect, it } from 'vitest';
import { safeReturnTo, verifyHref } from '../src/privacy/index.js';

describe('safeReturnTo / verifyHref (Phase 20 follow-up)', () => {
  it('accepts an in-app path', () => {
    expect(safeReturnTo('/settings/privacy')).toBe('/settings/privacy');
    expect(verifyHref('/settings/privacy')).toBe('/verify?returnTo=%2Fsettings%2Fprivacy');
  });

  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
    'settings',
    '',
    null,
    undefined,
    42,
    `/${'a'.repeat(300)}`,
  ])('refuses %j', (value) => {
    expect(safeReturnTo(value)).toBeNull();
    expect(verifyHref(/** @type {any} */ (value))).toBe('/verify');
  });
});
