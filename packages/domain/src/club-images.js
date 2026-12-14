// @ts-check

/**
 * Club images (Phase 26 follow-up): the generated placeholder logo shown while a club has no
 * logo, and the limits of a club cover. Pure rules: the server, web, mobile and admin all use
 * these, so a client refuses what the server would.
 */

/**
 * A colour pair from the night theme (`@vouch/ui-tokens`), by token name, so each app resolves
 * it from its own theme (web and admin as `--color-<kebab-name>` CSS variables, mobile from the
 * `night` object). Every pair is one of the theme's checked contrast pairs (`CONTRAST_PAIRS`).
 * @typedef {{ background: string, foreground: string }} TokenPair
 */

/** @type {ReadonlyMap<string, TokenPair>} */
const CATEGORY_COLOURS = new Map([
  ['tech', { background: 'celebrateFrom', foreground: 'onPrimary' }],
  ['cultural', { background: 'primary', foreground: 'onPrimary' }],
  ['dance_music', { background: 'primaryPressed', foreground: 'onPrimary' }],
  ['sports', { background: 'accent', foreground: 'onAccent' }],
  ['literary', { background: 'secondary', foreground: 'onSecondary' }],
  ['entrepreneurship', { background: 'accentSoft', foreground: 'accent' }],
  ['social_service', { background: 'successSoft', foreground: 'successText' }],
  ['other', { background: 'surface', foreground: 'text' }],
]);

/** Categories retired in Phase 26 (owner decision O8), shown in the colour of their new one. */
const LEGACY_CATEGORIES = new Map([
  ['dance', 'dance_music'],
  ['music', 'dance_music'],
  ['drama', 'cultural'],
  ['debate', 'literary'],
]);

/** Words left out of the initials ("Club of Robotics" → "CR", not "CO"). */
const SMALL_WORDS = new Set(['of', 'the', 'and', 'for', 'a', 'an', 'at', 'in', 'on', '&']);

/**
 * Up to two initials of a club name, upper case: the first letters of its first two words
 * (small words skipped when others remain), or the first two letters of a one-word name.
 * Letters and digits of any script count; a name with none gives "?".
 * @param {string} name
 */
export function clubInitials(name) {
  const words = String(name ?? '')
    .normalize('NFC')
    .split(/[\s\-_/.,:;|+()[\]{}"'’]+/u)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w.length > 0);
  const big = words.filter((w) => !SMALL_WORDS.has(w.toLowerCase()));
  const chosen = big.length > 0 ? big : words;
  const first = chosen.at(0);
  if (first === undefined) return '?';
  const second = chosen.at(1);
  const letters =
    second === undefined
      ? Array.from(first).slice(0, 2)
      : [Array.from(first)[0], Array.from(second)[0]];
  return letters.join('').toLocaleUpperCase('en-IN');
}

/**
 * The colour pair of a club category (unknown categories use `other`).
 * @param {string | null | undefined} category
 * @returns {TokenPair}
 */
export function clubCategoryColours(category) {
  const key = LEGACY_CATEGORIES.get(String(category)) ?? String(category);
  return CATEGORY_COLOURS.get(key) ?? /** @type {TokenPair} */ (CATEGORY_COLOURS.get('other'));
}

/**
 * The generated placeholder logo of a club without one: its initials on its category colour.
 * @param {{ name: string, category?: string | null }} club
 * @returns {{ initials: string } & TokenPair}
 */
export const clubPlaceholderLogo = (club) => ({
  initials: clubInitials(club.name),
  ...clubCategoryColours(club.category),
});

/** `celebrateFrom` → `--color-celebrate-from` (the web and admin CSS variable). @param {string} token */
export const tokenCssVar = (token) =>
  `var(--color-${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)})`;

/**
 * A club cover (owner decision): a wide banner, shown at 3:1. Smaller than the 10 MB upload cap,
 * and checked on the processed image (its 1080 px variant keeps the original's shape).
 */
export const CLUB_COVER = Object.freeze({
  /** Bytes of the file the client sends. */
  maxBytes: 5 * 1024 * 1024,
  /** Width ÷ height, inclusive. */
  minAspect: 2,
  maxAspect: 4,
  /** Pixels of the processed image (variants are never upscaled, so the original is wider). */
  minWidth: 900,
});

/**
 * Whether an image of this size may be a club cover.
 * @param {{ width: number, height: number } | null | undefined} size
 */
export function fitsClubCover(size) {
  if (!size || !(size.width > 0) || !(size.height > 0)) return false;
  const aspect = size.width / size.height;
  return (
    size.width >= CLUB_COVER.minWidth &&
    aspect >= CLUB_COVER.minAspect &&
    aspect <= CLUB_COVER.maxAspect
  );
}
