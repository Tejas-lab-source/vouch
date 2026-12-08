// @ts-check
import { en } from './en.js';
import { hiCore } from './hi-core.js';

/** @typedef {keyof typeof en} MessageKey */

/**
 * Locales shipped. A locale may be partial (Hindi covers the victim help screen, Phase 15A):
 * any key it lacks falls back to English.
 */
export const LOCALES = Object.freeze({ en, hi: { ...hiCore } });

/**
 * Loads every Hindi string (all features). The first screen only ships the help strings; code
 * that shows Hindi elsewhere awaits this before building a Hindi translator.
 */
export async function loadHindi() {
  const { hi } = await import('./hi.js');
  Object.assign(LOCALES.hi, hi);
}

/**
 * Builds a translator. `{name}` placeholders are replaced from `params`; an unknown key is a
 * programming error and throws, so a missing string is caught by tests, never shown.
 * @param {keyof typeof LOCALES} [locale]
 */
export function createTranslator(locale = 'en') {
  const messages = new Map([
    ...Object.entries(en),
    ...Object.entries(new Map(Object.entries(LOCALES)).get(locale) ?? {}),
  ]);
  /**
   * @param {MessageKey} key
   * @param {Record<string, string | number>} [params]
   * @returns {string}
   */
  return function t(key, params = {}) {
    const template = messages.get(key);
    if (template === undefined) throw new Error(`missing string: ${key}`);
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.hasOwn(params, name) ? String(new Map(Object.entries(params)).get(name)) : match,
    );
  };
}

/** The default (English) translator. */
export const t = createTranslator('en');

/**
 * Like `t`, for a key built at run time (for example `events.rate.tag.${code}`). An unknown key
 * still throws, so a missing string is caught by tests.
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 * @returns {string}
 */
export const tx = (key, params) => t(/** @type {MessageKey} */ (key), params);
