// @ts-check
import { describe, expect, it } from 'vitest';
import {
  ageOn,
  compareVersions,
  formatCount,
  isAdult,
  isEmail,
  isIsoDate,
  isOtp,
  maskPhone,
  normaliseIndianMobile,
  relativeTime,
} from '../src/index.js';

describe('domain rules', () => {
  const today = new Date('2026-11-22T10:00:00Z');

  it('age turns over on the birthday, not before', () => {
    expect(ageOn('2008-11-22', today)).toBe(18);
    expect(ageOn('2008-11-23', today)).toBe(17);
    expect(isAdult('2008-11-22', today)).toBe(true);
    expect(isAdult('2008-11-23', today)).toBe(false);
    expect(isAdult('not-a-date', today)).toBe(false);
  });

  it('validates dates, emails and codes', () => {
    expect(isIsoDate('2005-02-29')).toBe(false);
    expect(isIsoDate('2004-02-29')).toBe(true);
    expect(isEmail('a@northfield.example.edu')).toBe(true);
    expect(isEmail('nope')).toBe(false);
    expect(isOtp('123456')).toBe(true);
    expect(isOtp('12345a')).toBe(false);
  });

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.9.0', '1.0.0')).toBeLessThan(0);
  });

  it('formats relative times and counts', () => {
    expect(relativeTime(new Date('2026-11-22T09:59:30Z'), today)).toBe('now');
    expect(relativeTime(new Date('2026-11-22T09:55:00Z'), today)).toBe('5 min');
    expect(relativeTime(new Date('2026-11-22T07:00:00Z'), today)).toBe('3 h');
    expect(relativeTime(new Date('2026-11-20T10:00:00Z'), today)).toBe('2 d');
    expect(relativeTime(new Date('2026-10-01T10:00:00Z'), today)).toBe('2026-10-01');
    expect(formatCount(7)).toBe('7');
    expect(formatCount(250)).toBe('99+');
  });
});

describe('normaliseIndianMobile (Phase 15A)', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['0-9876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['(+91) 6000-000-000', '+916000000000'],
  ])('accepts %s', (input, expected) => {
    expect(normaliseIndianMobile(input)).toBe(expected);
  });
  it.each(['5876543210', '98765', '+1 2025550123', '98765432101', 'abc', ''])(
    'refuses %s',
    (input) => {
      expect(normaliseIndianMobile(input)).toBeNull();
    },
  );
  it('masks to the last four digits', () => {
    expect(maskPhone('+919876543210')).toBe('+91 ••••• •3210');
  });
});

describe('Phase 15A safety helpers', () => {
  it('report categories: intimate images first; help after the worst ones', async () => {
    const { REPORT_CATEGORIES, reportCategory } = await import('../src/index.js');
    expect(REPORT_CATEGORIES[0]?.code).toBe('intimate_image');
    expect(reportCategory('blackmail_extortion')?.help).toBe(true);
    expect(reportCategory('spam')?.help).toBe(false);
    expect(reportCategory('nope')).toBeNull();
  });

  it('in-chat tips for money asks, photo pressure and moving off the app', async () => {
    const { chatSafetyTip } = await import('../src/index.js');
    expect(chatSafetyTip('can you send ₹500 on gpay')).toBe('safety.chatTip.money');
    expect(chatSafetyTip('I need money urgently, please transfer')).toBe('safety.chatTip.money');
    expect(chatSafetyTip('send more pics')).toBe('safety.chatTip.photos');
    expect(chatSafetyTip("what's your whatsapp?")).toBe('safety.chatTip.offPlatform');
    expect(chatSafetyTip('see you at the library at 5')).toBeNull();
  });
});
