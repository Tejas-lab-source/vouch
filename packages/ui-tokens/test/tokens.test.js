// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The values the redesign retired, one per line (comments start with "# "). */
const retired = () =>
  readFileSync(join(process.cwd(), '../../docs/design/burgundy-paper/retired-styles.txt'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('# '));
import {
  contrast,
  CONTRAST_PAIRS,
  cssVariables,
  dark,
  icon,
  light,
  night,
  wordmark,
  radius,
  shadowDark,
  space,
  THEME_PAIRS,
  themes,
  type,
} from '../src/index.js';

const themeMap = JSON.parse(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed repo file
  readFileSync(
    new URL('../../../docs/design/burgundy-paper/theme-map.json', import.meta.url),
    'utf8',
  ),
);

describe('design tokens (Burgundy & Paper)', () => {
  it('has exactly two themes, light and dark', () => {
    expect(Object.keys(themes)).toEqual(['light', 'dark']);
  });

  it.each(Object.entries(themes))(
    'every required pair meets WCAG AA in the %s theme',
    (name, theme) => {
      const colours = new Map(Object.entries(theme));
      const ratio = (/** @type {string} */ fg, /** @type {string} */ bg) =>
        contrast(String(colours.get(fg)), String(colours.get(bg)));
      const extra = name === 'dark' ? THEME_PAIRS.dark : THEME_PAIRS.light;
      const failures = [...CONTRAST_PAIRS, ...extra]
        .filter(([fg, bg, min]) => ratio(fg, bg) < min)
        .map(([fg, bg, min]) => `${fg}/${bg} ${ratio(fg, bg).toFixed(2)} < ${min}`);
      expect(failures).toEqual([]);
    },
  );

  it('uses the colours of docs/design/burgundy-paper/theme-map.json, key for key', () => {
    expect({ ...light }).toEqual(themeMap.light);
    expect({ ...dark }).toEqual(themeMap.dark);
    expect(Object.keys(dark)).toEqual(Object.keys(light));
  });

  it('keeps `night` only as a deprecated alias of dark', () => {
    expect(night).toBe(dark);
  });

  it('keeps the spec type, spacing, radii and icon sizes', () => {
    expect([type.h1.size, type.h1.lineHeight, type.h1.weight, type.h1.family]).toEqual([
      34,
      41,
      600,
      'heading',
    ]);
    expect([type.h2.size, type.h3.size, type.h3.family]).toEqual([26, 18, 'body']);
    expect([type.body.size, type.small.size, type.label.size, type.caption.size]).toEqual([
      16, 14, 15, 12,
    ]);
    expect(Object.values(space)).toEqual([0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64]);
    expect(radius).toEqual({
      sm: 4,
      md: 8,
      card: 12,
      input: 8,
      chip: 999,
      bubble: 14,
      button: 8,
      modal: 12,
      pill: 999,
    });
    expect(icon).toEqual({
      strokeWidth: 1.5,
      absolute: true,
      sizes: { xs: 16, sm: 20, md: 24, lg: 28 },
    });
  });

  it('contrast is computed per WCAG (black on white is 21:1)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });

  it('emits light on :root, dark for the system setting and data-theme, and no effects', () => {
    const css = cssVariables();
    expect(css).toContain('color-scheme: light dark;');
    expect(css).toMatch(/:root \{[^}]*--color-primary: #7B2433;/);
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{[^}]*--color-primary: #E39AA5;/,
    );
    expect(css).toMatch(/:root\[data-theme='dark'\] \{[^}]*--color-background: #141011;/);
    expect(css).toMatch(/:root\[data-theme='light'\] \{[^}]*--color-background: #FAF7F2;/);
    expect(css).toContain(`--shadow-card: ${shadowDark.card};`);
    expect(css).toContain('--shadow-button: none;');
    expect(css).toContain('--icon-stroke: 1.5;');
    expect(css).toContain('--icon-md: 24px;');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('--touch-target: 44px;');
    // Phase 28: none of the retired values (docs/design/burgundy-paper/retired-styles.txt).
    for (const value of retired()) {
      expect(css.toLowerCase()).not.toContain(value.toLowerCase());
      expect(JSON.stringify(wordmark).toLowerCase()).not.toContain(value.toLowerCase());
    }
    expect(wordmark).not.toHaveProperty('gradient');
  });
});
