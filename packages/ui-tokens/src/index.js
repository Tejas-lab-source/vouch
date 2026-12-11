// @ts-check

/**
 * Design tokens: Direction E, "Modern Indian, trustworthy, fun" (docs/design/design-system.md,
 * the source of truth). Every brand value is here, once: the web CSS variables, the native
 * theme and the landing page read these. A test checks every text/background pair the
 * components use against WCAG AA in both themes.
 */

/** Spacing scale in px: 4, 8, 12, 16, 24, 32, 40, 48. */
export const space = Object.freeze({ 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32, 7: 40, 8: 48 });

/** Corner radii in px. */
export const radius = Object.freeze({
  sm: 8,
  md: 12,
  card: 16,
  input: 16,
  chip: 20,
  bubble: 20,
  button: 24,
  modal: 24,
  pill: 999,
});

/** The two font families (self-hosted; see `fontFiles`). */
export const fonts = Object.freeze({ heading: 'Poppins', body: 'Inter' });

/**
 * Type scale: family, size and line height in px, weight. `h1`, `h2`, `body` and `caption` are
 * the spec; `label` (buttons, list titles) is derived from body.
 * @typedef {{ family: 'heading' | 'body', size: number, lineHeight: number, weight: 400 | 500 | 600 | 700 }} TypeStyle
 */
export const type = Object.freeze({
  h1: { family: 'heading', size: 30, lineHeight: 38, weight: 700 },
  h2: { family: 'heading', size: 20, lineHeight: 28, weight: 600 },
  body: { family: 'body', size: 15, lineHeight: 22, weight: 400 },
  label: { family: 'body', size: 15, lineHeight: 20, weight: 600 },
  caption: { family: 'body', size: 12, lineHeight: 16, weight: 500 },
});

/**
 * Native font family names per family and weight (React Native picks a file by name, not by
 * `fontWeight`): the names `@expo-google-fonts/*` registers.
 */
export const nativeFontFamily = Object.freeze({
  heading: Object.freeze({ 600: 'Poppins_600SemiBold', 700: 'Poppins_700Bold' }),
  body: Object.freeze({
    400: 'Inter_400Regular',
    500: 'Inter_500Medium',
    600: 'Inter_600SemiBold',
  }),
});

/** The font stacks for CSS (system fonts while the web fonts load). */
export const fontStack = Object.freeze({
  heading: "'Poppins', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  body: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
});

/** @deprecated The body stack; kept for callers of the Phase 11 name. */
export const fontFamily = fontStack.body;

/** Shadows (CSS) for cards, buttons and modals; inputs have none, only a 1px border. */
export const shadow = Object.freeze({
  card: '0 6px 16px rgba(0,0,0,0.10)',
  button: '0 2px 8px rgba(0,0,0,0.08)',
  modal: '0 12px 32px rgba(0,0,0,0.16)',
});

/** The same shadows for React Native (iOS shadow props and the Android elevation). */
export const nativeShadow = Object.freeze({
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 4,
  },
  button: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  modal: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.16,
    shadowRadius: 32,
    elevation: 12,
  },
});

/** Icons: Lucide outline at this stroke width. */
export const icon = Object.freeze({ strokeWidth: 1.8, size: 22 });

/** Motion durations in ms and the easing. Reduced motion turns durations to 0. */
export const motion = Object.freeze({
  fast: 120,
  base: 200,
  slow: 320,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
});

/** The smallest touch target in px (WCAG 2.5.5 / platform guidelines). */
export const minTouchTarget = 44;

/**
 * Colour themes. Keys are semantic, never literal colours, so components work in both.
 * The spec colours are `primary`, `secondary`, `background`, `surface`, `text`, `textMuted`,
 * `success` and `danger` (error). `*Text` variants are the colour to use for text and
 * outlines on the theme's backgrounds; where a spec colour is under 4.5:1 there, the variant
 * is the smallest lightness change that passes (docs/design/design-system.md lists each).
 * @typedef {{
 *   primary: string, primaryPressed: string, primaryDisabled: string, onPrimary: string, primaryText: string,
 *   secondary: string, onSecondary: string, primaryOnSecondary: string,
 *   background: string, surface: string, surfaceMuted: string,
 *   border: string, borderSubtle: string,
 *   text: string, textMuted: string,
 *   success: string, successText: string, successSoft: string,
 *   warningText: string, warningSoft: string,
 *   danger: string, dangerPressed: string, onDanger: string, dangerText: string, dangerSoft: string,
 *   focus: string, scrim: string,
 *   celebrateFrom: string, celebrateTo: string,
 * }} Theme
 */

/** @type {Readonly<Theme>} */
export const light = Object.freeze({
  primary: '#DB2777',
  primaryPressed: '#B51A5B',
  primaryDisabled: '#F2B3CD',
  onPrimary: '#FFFFFF',
  primaryText: '#C2185B',
  secondary: '#FCE7F1',
  onSecondary: '#1E1436',
  primaryOnSecondary: '#B51A5B',
  background: '#FAF6FF',
  surface: '#FFFFFF',
  surfaceMuted: '#F1EAFB',
  border: '#8A80A3',
  borderSubtle: '#E6DDF3',
  text: '#1E1436',
  textMuted: '#665C80',
  success: '#16A34A',
  successText: '#11813B',
  successSoft: '#DCFCE7',
  warningText: '#92400E',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerPressed: '#B91C1C',
  onDanger: '#FFFFFF',
  dangerText: '#CA2121',
  dangerSoft: '#FEE2E2',
  focus: '#7C3AED',
  scrim: 'rgba(20, 10, 40, 0.55)',
  celebrateFrom: '#5B2391',
  celebrateTo: '#1A0F35',
});

/** @type {Readonly<Theme>} */
export const dark = Object.freeze({
  primary: '#DB2777',
  primaryPressed: '#B51A5B',
  primaryDisabled: '#5A2A4F',
  onPrimary: '#FFFFFF',
  primaryText: '#FF85B3',
  secondary: '#3A1F4F',
  onSecondary: '#FFFFFF',
  primaryOnSecondary: '#FF85B3',
  background: '#1A0F35',
  surface: '#261848',
  surfaceMuted: '#2F1F56',
  border: '#7A6E9E',
  borderSubtle: '#33245E',
  text: '#FFFFFF',
  textMuted: '#B9AEDB',
  success: '#22C55E',
  successText: '#4ADE80',
  successSoft: '#123326',
  warningText: '#FFC447',
  warningSoft: '#3A2A12',
  danger: '#DC2626',
  dangerPressed: '#B91C1C',
  onDanger: '#FFFFFF',
  dangerText: '#FF8A8A',
  dangerSoft: '#3D1A33',
  focus: '#FFC447',
  scrim: 'rgba(8, 4, 20, 0.72)',
  celebrateFrom: '#5B2391',
  celebrateTo: '#1A0F35',
});

export const themes = Object.freeze({ light, dark });

/**
 * The text/background pairs the components use, and the ratio each must meet:
 * [foreground, background, min]. 4.5 for text, 3 for outlines, icons and focus rings.
 * @type {readonly [keyof Theme, keyof Theme, number][]}
 */
export const CONTRAST_PAIRS = Object.freeze([
  ['text', 'background', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'secondary', 4.5],
  ['onSecondary', 'secondary', 4.5],
  ['primaryOnSecondary', 'secondary', 4.5],
  ['textMuted', 'background', 4.5],
  ['textMuted', 'surface', 4.5],
  ['onPrimary', 'primary', 4.5],
  ['onPrimary', 'primaryPressed', 4.5],
  ['onDanger', 'danger', 4.5],
  ['onDanger', 'dangerPressed', 4.5],
  ['primaryText', 'background', 4.5],
  ['primaryText', 'surface', 4.5],
  ['dangerText', 'background', 4.5],
  ['dangerText', 'surface', 4.5],
  ['dangerText', 'dangerSoft', 4.5],
  ['successText', 'background', 4.5],
  ['successText', 'surface', 4.5],
  ['successText', 'successSoft', 4.5],
  ['warningText', 'warningSoft', 4.5],
  ['warningText', 'surface', 4.5],
  ['primary', 'background', 3],
  ['primary', 'surface', 3],
  ['success', 'surface', 3],
  ['border', 'background', 3],
  ['border', 'surface', 3],
  ['focus', 'background', 3],
  ['focus', 'surface', 3],
  ['onPrimary', 'celebrateFrom', 4.5],
  ['onPrimary', 'celebrateTo', 4.5],
]);

/** Pairs that differ by theme: the pressed secondary button (pink text on soft pink). */
export const THEME_PAIRS = Object.freeze({
  light: /** @type {readonly [keyof Theme, keyof Theme, number][]} */ ([
    ['primaryPressed', 'secondary', 4.5],
  ]),
  dark: /** @type {readonly [keyof Theme, keyof Theme, number][]} */ ([
    ['primaryText', 'secondary', 4.5],
  ]),
});

/** Relative luminance of `#rrggbb` (WCAG 2.x). @param {string} hex */
export function luminance(hex) {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast ratio of two colours. @param {string} a @param {string} b */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
}

/** @param {string} name camelCase */
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * CSS custom properties for the web: `:root` holds the light theme and the scales;
 * `prefers-color-scheme: dark` and `[data-theme="dark"]` switch colours; reduced motion zeroes
 * durations.
 */
export function cssVariables() {
  /** @param {Theme} theme */
  const colours = (theme) =>
    Object.entries(theme)
      .map(([key, value]) => `  --color-${kebab(key)}: ${value};`)
      .join('\n');
  const scales = [
    ...Object.entries(space).map(([k, v]) => `  --space-${k}: ${v}px;`),
    ...Object.entries(radius).map(([k, v]) => `  --radius-${k}: ${v}px;`),
    ...Object.entries(type).flatMap(([k, v]) => [
      `  --type-${k}-family: var(--font-${v.family});`,
      `  --type-${k}-size: ${v.size}px;`,
      `  --type-${k}-line: ${v.lineHeight}px;`,
      `  --type-${k}-weight: ${v.weight};`,
    ]),
    ...Object.entries(shadow).map(([k, v]) => `  --shadow-${k}: ${v};`),
    `  --font-heading: ${fontStack.heading};`,
    `  --font-body: ${fontStack.body};`,
    `  --icon-stroke: ${icon.strokeWidth};`,
    `  --motion-fast: ${motion.fast}ms;`,
    `  --motion-base: ${motion.base}ms;`,
    `  --motion-slow: ${motion.slow}ms;`,
    `  --motion-easing: ${motion.easing};`,
    `  --touch-target: ${minTouchTarget}px;`,
  ].join('\n');
  return [
    `:root {\n  color-scheme: light;\n${colours(light)}\n${scales}\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme='light']) {\n    color-scheme: dark;\n${colours(dark).replace(/^/gm, '  ')}\n  }\n}`,
    `:root[data-theme='dark'] {\n  color-scheme: dark;\n${colours(dark)}\n}`,
    `@media (prefers-reduced-motion: reduce) {\n  :root {\n    --motion-fast: 0ms;\n    --motion-base: 0ms;\n    --motion-slow: 0ms;\n  }\n}`,
  ].join('\n\n');
}

/**
 * The "Vouch" logo, as SVG paths (traced from the owner's logo, so it needs no font): one source
 * for the web, mobile and the landing page. The letters take the theme's text colour (dark on
 * light, white on dark); the loop that stands for the "O" is always the blue-to-teal gradient.
 * `mark` is the loop alone (favicon, app icon).
 */
export const wordmark = Object.freeze({
  viewBox: '4 404 1022 198',
  letters:
    'M100 593C92 589 93 591 55 514C17 432 12 422 12 419C12 416 12 416 32 416C50 416 52 416 55 418C57 419 60 424 70 448C78 463 87 482 91 491C94 500 99 509 100 511C108 529 110 533 111 532C112 531 139 473 153 442C165 414 163 416 187 416C208 416 210 416 209 421C208 424 193 455 162 520C126 595 130 589 122 592C115 596 106 596 100 593ZM578 594C562 590 553 585 542 575C530 562 525 551 521 533C520 522 519 419 521 417C523 416 557 416 559 417C560 418 560 431 560 470C560 526 560 531 565 539C571 548 578 553 589 556C606 560 623 551 631 536C634 530 634 530 634 474C634 443 635 418 635 417C636 416 641 416 655 416C672 416 673 416 674 418C675 420 675 436 675 475C674 528 674 531 672 539C665 566 646 585 620 593C613 595 586 595 578 594ZM766 595C766 594 762 593 758 593C727 585 701 559 694 526C683 484 703 441 741 422C775 405 813 411 842 437C850 445 850 446 836 459C830 465 824 470 823 470C822 470 819 468 815 465C794 446 766 447 747 466C726 487 726 521 747 542C766 561 794 562 816 542C819 540 822 538 823 538C824 538 830 543 836 549C849 561 849 563 844 568C835 578 816 589 803 592C797 594 769 596 766 595ZM866 590C865 587 865 421 866 418C867 416 868 416 886 416C903 416 904 416 905 418C906 419 906 431 906 451L906 482L942 482L978 482L978 450C978 424 978 418 979 417C980 416 986 416 999 416L1018 416L1018 421C1019 428 1019 587 1018 590C1017 592 1017 592 999 592C985 592 980 592 979 591C978 590 978 578 978 555L978 522L942 522L906 522L906 555C906 578 906 590 905 591C904 592 899 592 885 592C868 592 867 592 866 590Z',
  loop: 'M278 594C270 591 268 590 257 581C248 573 233 556 223 544C199 512 198 470 223 440C249 409 295 402 328 426C335 431 347 443 350 448C352 452 359 452 361 448C364 443 376 431 382 427C391 420 398 417 409 414C448 404 489 427 502 466C505 477 506 497 504 509C500 526 490 542 467 566C445 589 435 595 418 595C398 595 382 583 364 554C360 547 359 547 355 547C351 547 351 547 342 560C330 578 322 587 308 593C300 596 287 597 278 594ZM299 539C303 535 306 531 314 519C316 515 320 510 322 507C328 498 328 495 318 481C304 461 297 456 282 456C269 456 257 463 251 476C248 482 248 483 248 493C248 502 249 504 251 508C255 514 266 527 275 535C283 543 283 543 289 543C295 543 295 543 299 539ZM429 541C432 539 446 526 454 516C456 513 459 509 460 505C463 499 463 498 463 490C462 479 460 472 452 465C445 458 438 456 428 456C413 456 406 461 392 481C381 497 381 497 395 519C402 529 410 539 413 541C416 544 425 544 429 541Z',
  gradient: Object.freeze({ x1: 205, x2: 504, from: '#278FFE', to: '#19E7D3' }),
  markViewBox: '196 396 318 214',
});
