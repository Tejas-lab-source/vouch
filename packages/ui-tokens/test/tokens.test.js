// @ts-check
import { describe, expect, it } from 'vitest';
import {
  contrast,
  CONTRAST_PAIRS,
  cssVariables,
  dark,
  light,
  night,
  radius,
  space,
  THEME_PAIRS,
  themes,
  type,
} from '../src/index.js';

describe('design tokens', () => {
  it.each(Object.entries(themes))(
    'every required pair meets WCAG AA in the %s theme',
    (_name, theme) => {
      const colours = new Map(Object.entries(theme));
      const ratio = (/** @type {string} */ fg, /** @type {string} */ bg) =>
        contrast(String(colours.get(fg)), String(colours.get(bg)));
      const pairs = [...CONTRAST_PAIRS, ...THEME_PAIRS.night];
      const failures = pairs
        .filter(([fg, bg, min]) => ratio(fg, bg) < min)
        .map(([fg, bg, min]) => `${fg}/${bg} ${ratio(fg, bg).toFixed(2)} < ${min}`);
      expect(failures).toEqual([]);
    },
  );

  it('keeps the evening campus colours of docs/design/design-system.md', () => {
    const spec = (/** @type {import('../src/index.js').Theme} */ t) => [
      t.primary,
      t.primaryTo,
      t.accent,
      t.background,
      t.surface,
      t.text,
      t.textMuted,
      t.success,
      t.danger,
    ];
    expect(spec(night)).toEqual([
      '#DB2777',
      '#C81E68',
      '#FFC447',
      '#1A0F35',
      '#241446',
      '#FFFFFF',
      '#B9AEDB',
      '#22C55E',
      '#DC2626',
    ]);
  });

  it('has one look: the old theme names are the night theme', () => {
    expect(light).toBe(night);
    expect(dark).toBe(night);
  });

  it('keeps the spec type, spacing and radii', () => {
    expect([type.h1.size, type.h1.weight, type.h2.size, type.h2.weight]).toEqual([
      30, 700, 20, 600,
    ]);
    expect([type.body.size, type.caption.size, type.caption.weight]).toEqual([15, 12, 500]);
    expect(Object.values(space).slice(1)).toEqual([4, 8, 12, 16, 24, 32, 40, 48]);
    expect([radius.card, radius.button, radius.input, radius.chip, radius.modal]).toEqual([
      16, 24, 16, 20, 24,
    ]);
  });

  it('contrast is computed per WCAG (black on white is 21:1)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });

  it('emits CSS variables for the night theme, fonts, shadows and reduced motion', () => {
    const css = cssVariables();
    expect(css).toContain('--color-primary: #DB2777;');
    expect(css).toContain('--color-background: #1A0F35;');
    expect(css).toContain('--color-accent: #FFC447;');
    expect(css).toContain('color-scheme: dark;');
    expect(css).not.toContain('prefers-color-scheme');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('--touch-target: 44px;');
    expect(css).toContain("--font-heading: 'Poppins'");
    expect(css).toContain('--shadow-card: 0 20px 50px rgba(0,0,0,0.45);');
  });
});
