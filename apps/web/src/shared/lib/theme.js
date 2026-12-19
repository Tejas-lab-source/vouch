// @ts-check

/** Where the web app keeps the Appearance choice (also read by public/theme-init.js). */
export const THEME_KEY = 'vouch.theme';

/** @typedef {'system' | 'light' | 'dark'} ThemePreference */

/** @type {readonly ThemePreference[]} */
export const THEME_PREFERENCES = Object.freeze(['system', 'light', 'dark']);

/** @param {unknown} value @returns {value is ThemePreference} */
const isPreference = (value) => value === 'system' || value === 'light' || value === 'dark';

/**
 * The saved Appearance choice; "system" when none is saved or storage is blocked.
 * @returns {ThemePreference}
 */
export function getThemePreference() {
  try {
    const saved = globalThis.localStorage.getItem(THEME_KEY);
    return isPreference(saved) ? saved : 'system';
  } catch {
    return 'system';
  }
}

/**
 * Saves the choice on this device and applies it now: `data-theme` on `<html>` for light or
 * dark; no attribute for system (the CSS follows `prefers-color-scheme`).
 * @param {ThemePreference} preference
 */
export function setThemePreference(preference) {
  try {
    if (preference === 'system') globalThis.localStorage.removeItem(THEME_KEY);
    else globalThis.localStorage.setItem(THEME_KEY, preference);
  } catch {
    // Applied for this visit only.
  }
  const root = globalThis.document?.documentElement;
  if (!root) return;
  if (preference === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', preference);
}
