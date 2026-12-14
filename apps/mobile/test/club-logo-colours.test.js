// @ts-check
import { clubCategoryColours } from '@vouch/domain';
import { contrast, night } from '@vouch/ui-tokens';
import { describe, expect, it } from 'vitest';

/**
 * Phase 26 follow-up: the generated club logo uses night theme token pairs by category. This
 * lives here (not in packages/domain) because the API image ships domain without ui-tokens.
 */
const theme = new Map(Object.entries(night));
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

describe('club placeholder logo colours', () => {
  it('uses only night theme tokens, each pair readable (4.5:1), never the old red', () => {
    for (const category of CATEGORIES) {
      const { background, foreground } = clubCategoryColours(category);
      const bg = theme.get(background);
      const fg = theme.get(foreground);
      expect(bg, background).toMatch(/^#[0-9A-F]{6}$/i);
      expect(fg, foreground).toMatch(/^#[0-9A-F]{6}$/i);
      expect(contrast(String(fg), String(bg)), category).toBeGreaterThanOrEqual(4.5);
      expect(String(bg).toUpperCase()).not.toBe('#D62828');
      expect(String(fg).toUpperCase()).not.toBe('#D62828');
    }
  });
});
