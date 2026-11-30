// @ts-check
import { describe, expect, it } from 'vitest';
import { CLUB_GUIDELINES, clubGuidelines, LATEST_CLUB_GUIDELINES } from '../src/club-guidelines.js';

describe('club posting guidelines (Phase 15B)', () => {
  it('ships the version the server asks for, with the key rules, as a draft for legal review', () => {
    const latest = clubGuidelines(LATEST_CLUB_GUIDELINES);
    expect(latest?.version).toBe('2026-12-draft');
    expect(latest?.status).toBe('draft');
    const text = JSON.stringify(latest);
    for (const rule of ['5 posts per club per day', 'intimate images', 'https://', 'never shown']) {
      expect(text).toContain(rule);
    }
    expect(clubGuidelines('1999-01')).toBeNull();
    expect([...CLUB_GUIDELINES.keys()]).toContain(LATEST_CLUB_GUIDELINES);
  });
});
