// @ts-check
import { describe, expect, it } from 'vitest';
import {
  CLUB_COVER,
  clubCategoryColours,
  clubInitials,
  clubPlaceholderLogo,
  fitsClubCover,
  tokenCssVar,
} from '../src/index.js';

const CATEGORIES = [
  'tech',
  'cultural',
  'dance_music',
  'sports',
  'literary',
  'entrepreneurship',
  'social_service',
  'other',
];

// Contrast against the real night tokens is checked in apps/mobile/test/club-logo-colours.test.js
// (domain must not depend on ui-tokens: the API image ships domain without it).
describe('club placeholder logo (Phase 26 follow-up)', () => {
  it('takes the first letters of the first two words', () => {
    expect(clubInitials('Robotics Club')).toBe('RC');
    expect(clubInitials('  coding   circle ')).toBe('CC');
    expect(clubInitials('Club of Robotics')).toBe('CR');
    expect(clubInitials('The Debating Society')).toBe('DS');
    expect(clubInitials('E-Cell')).toBe('EC');
  });

  it('uses two letters of a one-word name, and never more than two', () => {
    expect(clubInitials('Rotaract')).toBe('RO');
    expect(clubInitials('A')).toBe('A');
    expect(clubInitials('Alpha Beta Gamma Delta')).toBe('AB');
  });

  it('keeps digits and other scripts, and falls back to "?"', () => {
    expect(clubInitials('3D Printing')).toBe('3P');
    expect(clubInitials('संगीत क्लब')).toBe('सक');
    expect(clubInitials('!!! ---')).toBe('?');
    expect(clubInitials('')).toBe('?');
  });

  it('gives every category its own night colour pair', () => {
    const pairs = CATEGORIES.map((c) => JSON.stringify(clubCategoryColours(c)));
    expect(new Set(pairs).size).toBe(CATEGORIES.length);
  });

  it('shows legacy categories in the colour of their new one, and unknown ones as other', () => {
    expect(clubCategoryColours('dance')).toEqual(clubCategoryColours('dance_music'));
    expect(clubCategoryColours('music')).toEqual(clubCategoryColours('dance_music'));
    expect(clubCategoryColours('drama')).toEqual(clubCategoryColours('cultural'));
    expect(clubCategoryColours('debate')).toEqual(clubCategoryColours('literary'));
    expect(clubCategoryColours('nope')).toEqual(clubCategoryColours('other'));
    expect(clubCategoryColours(null)).toEqual(clubCategoryColours('other'));
  });

  it('combines initials and colours, and names the CSS variable', () => {
    expect(clubPlaceholderLogo({ name: 'Robotics Club', category: 'tech' })).toEqual({
      initials: 'RC',
      background: 'celebrateFrom',
      foreground: 'onPrimary',
    });
    expect(tokenCssVar('celebrateFrom')).toBe('var(--color-celebrate-from)');
    expect(tokenCssVar('primary')).toBe('var(--color-primary)');
  });
});

describe('club cover limits (Phase 26 follow-up)', () => {
  it('is smaller than the general upload cap', () => {
    expect(CLUB_COVER.maxBytes).toBe(5 * 1024 * 1024);
  });

  it('accepts a wide banner between 2:1 and 4:1, at least 900 px wide', () => {
    expect(fitsClubCover({ width: 1080, height: 360 })).toBe(true);
    expect(fitsClubCover({ width: 1080, height: 540 })).toBe(true);
    expect(fitsClubCover({ width: 1080, height: 270 })).toBe(true);
    expect(fitsClubCover({ width: 900, height: 300 })).toBe(true);
  });

  it('refuses square, tall, too-thin, too-small or unknown images', () => {
    expect(fitsClubCover({ width: 1080, height: 1080 })).toBe(false);
    expect(fitsClubCover({ width: 1080, height: 608 })).toBe(false);
    expect(fitsClubCover({ width: 1080, height: 260 })).toBe(false);
    expect(fitsClubCover({ width: 800, height: 300 })).toBe(false);
    expect(fitsClubCover(null)).toBe(false);
    expect(fitsClubCover({ width: 0, height: 0 })).toBe(false);
  });
});
