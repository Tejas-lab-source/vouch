// @ts-check
import { en } from './en.js';
import { hiCore } from './hi-core.js';

/**
 * Every English key: the core catalog (`en.js`, in the first download) and the feature
 * catalogs (`en-<feature>.js`), which register when their feature's code loads. Type-only
 * imports: nothing here pulls a feature catalog into a bundle.
 * @typedef {keyof (typeof en
 *   & typeof import('./en-radar.js').enRadar
 *   & typeof import('./en-gossip.js').enGossip
 *   & typeof import('./en-search.js').enSearch
 *   & typeof import('./en-events.js').enEvents
 *   & typeof import('./en-games.js').enGames
 *   & typeof import('./en-admin.js').enAdmin
 *   & typeof import('./en-feed.js').enFeed
 *   & typeof import('./en-college.js').enCollege
 *   & typeof import('./en-face.js').enFace
 *   & typeof import('./en-simple.js').enSimple
 *   & typeof import('./en-free-now.js').enFreeNow)} MessageKey
 */

/**
 * English strings known so far: the core, then each registered feature catalog.
 * @type {Map<string, string>}
 */
const english = new Map(Object.entries(en));

/**
 * Hindi strings known so far. Hindi is partial (Phase 15A: the victim help screen first);
 * any key it lacks falls back to English. The rest loads with `loadHindi()`.
 * @type {Map<string, string>}
 */
const hindi = new Map(Object.entries(hiCore));

/**
 * Locales shipped. Read-only views of what is registered now.
 */
export const LOCALES = Object.freeze({
  get en() {
    return Object.fromEntries(english);
  },
  get hi() {
    return Object.fromEntries(hindi);
  },
});

/**
 * Adds a feature's English strings (its `@vouch/i18n/<feature>` entry calls this when the
 * feature's chunk loads). Idempotent.
 * @param {Readonly<Record<string, string>>} catalog
 */
export function registerStrings(catalog) {
  for (const [key, text] of Object.entries(catalog)) english.set(key, text);
}

/**
 * Loads every Hindi string (all features). The first screen only ships the help strings; code
 * that shows Hindi elsewhere awaits this before building a Hindi translator.
 */
export async function loadHindi() {
  const { hi } = await import('./hi.js');
  for (const [key, text] of Object.entries(hi)) if (text !== undefined) hindi.set(key, text);
}

/**
 * Builds a translator. `{name}` placeholders are replaced from `params`; an unknown key is a
 * programming error and throws, so a missing string is caught by tests, never shown. Keys are
 * looked up at call time, so strings registered later are found.
 * @param {'en' | 'hi'} [locale]
 */
export function createTranslator(locale = 'en') {
  /**
   * @param {MessageKey} key
   * @param {Record<string, string | number>} [params]
   * @returns {string}
   */
  return function t(key, params = {}) {
    const template = (locale === 'hi' ? hindi.get(key) : undefined) ?? english.get(key);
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
