// @ts-check
import { fireEvent, render, screen } from '@testing-library/react';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppearanceSetting } from '../src/features/appearance/AppearanceSetting.jsx';
import { getThemePreference, setThemePreference, THEME_KEY } from '../src/shared/lib/theme.js';

afterEach(() => {
  globalThis.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('Phase 28 theme switching (D4)', () => {
  it('defaults to System: no data-theme, nothing saved', () => {
    expect(getThemePreference()).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('saves Light / Dark on the device and sets data-theme; System clears both', () => {
    setThemePreference('dark');
    expect(globalThis.localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    setThemePreference('system');
    expect(globalThis.localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('the Appearance setting offers System, Light and Dark and applies the choice', () => {
    render(<AppearanceSetting />);
    expect(
      /** @type {HTMLInputElement} */ (screen.getByRole('radio', { name: 'System' })).checked,
    ).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(getThemePreference()).toBe('light');
  });

  it('applies the saved theme before first paint from a same-site script (CSP: no inline)', async () => {
    const html = await readFile(join(process.cwd(), 'index.html'), 'utf8');
    expect(html).toMatch(/<head>[\s\S]*<script src="\/theme-init\.js"><\/script>[\s\S]*<\/head>/);
    const init = await readFile(join(process.cwd(), 'public/theme-init.js'), 'utf8');
    expect(init).toContain(`'${THEME_KEY}'`);
  });
});
