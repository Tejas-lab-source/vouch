// @ts-check
import {
  dark,
  icon,
  light,
  minTouchTarget,
  nativeFontFamily,
  nativeShadow,
  nativeShadowDark,
  radius,
  space,
  type,
} from '@vouch/ui-tokens';
import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

/**
 * The React Native text style for a type token: the font file for its family and weight (React
 * Native picks fonts by name, so `fontWeight` is not set), size and line height.
 * @param {keyof typeof type} name
 * @param {400 | 500 | 600 | 700} [weight]  Overrides the token's weight.
 */
export function font(name, weight) {
  const style = /** @type {import('@vouch/ui-tokens').TypeStyle} */ (STYLES.get(name));
  const files = FILES.get(style.family) ?? new Map();
  const fontFamily = files.get(weight ?? style.weight) ?? files.get(style.weight);
  return { fontFamily, fontSize: style.size, lineHeight: style.lineHeight };
}

const STYLES = new Map(Object.entries(type));
/** @type {Map<string, Map<number, string>>} */
const FILES = new Map(
  Object.entries(nativeFontFamily).map(([family, byWeight]) => [
    family,
    new Map(Object.entries(byWeight).map(([w, file]) => [Number(w), file])),
  ]),
);

/** @typedef {'system' | 'light' | 'dark'} ThemePreference */

/** @type {readonly ThemePreference[]} */
export const THEME_PREFERENCES = Object.freeze(['system', 'light', 'dark']);

/** Where the app keeps the Appearance choice (a small non-personal preference). */
export const THEME_KEY = 'vouch.theme';

/** @type {{ preference: ThemePreference, listeners: Set<() => void>, storage: { set: (key: string, value: string) => Promise<void> } | null }} */
const store = { preference: 'system', listeners: new Set(), storage: null };

/** @param {unknown} value @returns {value is ThemePreference} */
const isPreference = (value) => value === 'system' || value === 'light' || value === 'dark';

/**
 * Connects the Appearance choice to the device's storage and loads the saved value (call once
 * at start-up). Until it loads, the theme follows the system.
 * @param {{ get: (key: string) => Promise<string | null>, set: (key: string, value: string) => Promise<void> }} storage
 */
export async function loadThemePreference(storage) {
  store.storage = storage;
  try {
    const saved = await storage.get(THEME_KEY);
    if (isPreference(saved)) setPreference(saved);
  } catch {
    // Follow the system.
  }
}

/** @param {ThemePreference} preference */
function setPreference(preference) {
  if (store.preference === preference) return;
  store.preference = preference;
  for (const listener of store.listeners) listener();
}

/**
 * Saves and applies the Appearance choice (Phase 28, D4).
 * @param {ThemePreference} preference
 */
export function setThemePreference(preference) {
  setPreference(preference);
  void store.storage?.set(THEME_KEY, preference).catch(() => undefined);
}

/** @param {() => void} listener */
const subscribe = (listener) => {
  store.listeners.add(listener);
  return () => store.listeners.delete(listener);
};
const snapshot = () => store.preference;

/** The current Appearance choice ("system", "light" or "dark"). */
export function useThemePreference() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * The token theme: light or dark, from the Appearance choice, or the device setting when the
 * choice is System.
 */
export function useTheme() {
  const preference = useThemePreference();
  const system = useColorScheme();
  const scheme = /** @type {'light' | 'dark'} */ (
    preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference
  );
  const colors = scheme === 'dark' ? dark : light;
  const shadow = scheme === 'dark' ? nativeShadowDark : nativeShadow;
  return { scheme, colors, space, radius, type, font, shadow, icon, minTouchTarget };
}

/** @typedef {ReturnType<typeof useTheme>} NativeTheme */
