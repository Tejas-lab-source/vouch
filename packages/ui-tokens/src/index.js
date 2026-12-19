// @ts-check

/**
 * Design tokens: Burgundy & Paper (Phase 28; docs/design/burgundy-paper/DESIGN-SPEC.md, the
 * source of truth). Every brand value is here, once: the web CSS variables, the native theme
 * and the landing page read these. A test checks every text/background pair the components
 * use against WCAG AA in both themes (light and dark).
 */

/** Spacing scale in px (4 px grid): 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. */
export const space = Object.freeze({
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 32,
  8: 40,
  9: 48,
  10: 64,
});

/** Corner radii in px. */
export const radius = Object.freeze({
  sm: 4,
  md: 8,
  card: 12,
  input: 8,
  chip: 999,
  // The bubble's tail corner is 4 (radius.sm).
  bubble: 14,
  button: 8,
  modal: 12,
  pill: 999,
});

/** The two font families (self-hosted; see `fontFiles`). */
export const fonts = Object.freeze({ heading: 'EB Garamond', body: 'Inter' });

/**
 * Type scale: family, size and line height in px, weight. The heading family (EB Garamond) is
 * only for h1, h2, profile names, modal titles and the wordmark; never below 20 px.
 * @typedef {{ family: 'heading' | 'body', size: number, lineHeight: number, weight: 400 | 500 | 600 | 700 }} TypeStyle
 */
export const type = Object.freeze({
  h1: { family: 'heading', size: 34, lineHeight: 41, weight: 600 },
  h2: { family: 'heading', size: 26, lineHeight: 34, weight: 600 },
  h3: { family: 'body', size: 18, lineHeight: 26, weight: 600 },
  body: { family: 'body', size: 16, lineHeight: 24, weight: 400 },
  small: { family: 'body', size: 14, lineHeight: 20, weight: 400 },
  label: { family: 'body', size: 15, lineHeight: 20, weight: 600 },
  caption: { family: 'body', size: 12, lineHeight: 16, weight: 500 },
});

/**
 * Native font family names per family and weight (React Native picks a file by name, not by
 * `fontWeight`): the names `@expo-google-fonts/*` registers.
 */
export const nativeFontFamily = Object.freeze({
  heading: Object.freeze({ 400: 'EBGaramond_400Regular', 600: 'EBGaramond_600SemiBold' }),
  body: Object.freeze({
    400: 'Inter_400Regular',
    500: 'Inter_500Medium',
    600: 'Inter_600SemiBold',
    700: 'Inter_700Bold',
  }),
});

/** The font stacks for CSS (system fonts while the web fonts load). */
export const fontStack = Object.freeze({
  heading: "'EB Garamond', Georgia, 'Times New Roman', serif",
  body: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif",
});

/** @deprecated The body stack; kept for callers of the Phase 11 name. */
export const fontFamily = fontStack.body;

/**
 * Shadows (CSS), light mode: only the swipe card, modals, sheets, popovers and toasts have one;
 * everything else is a hairline. Buttons have none.
 */
export const shadow = Object.freeze({
  card: '0 1px 2px rgba(29,23,21,0.05), 0 8px 24px rgba(29,23,21,0.07)',
  button: 'none',
  modal: '0 2px 6px rgba(29,23,21,0.06), 0 20px 48px rgba(29,23,21,0.14)',
});

/** Dark mode shadows (CSS): depth comes from borders and lighter surfaces instead. */
export const shadowDark = Object.freeze({
  card: 'none',
  button: 'none',
  modal: '0 16px 48px rgba(0,0,0,0.5)',
});

const noShadow = Object.freeze({
  shadowColor: 'transparent',
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0,
  shadowRadius: 0,
  elevation: 0,
});

/** The same shadows for React Native (iOS shadow props and the Android elevation), light. */
export const nativeShadow = Object.freeze({
  card: {
    shadowColor: '#1D1715',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 2,
  },
  button: noShadow,
  modal: {
    shadowColor: '#1D1715',
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.14,
    shadowRadius: 48,
    elevation: 8,
  },
});

/** React Native shadows for dark mode. */
export const nativeShadowDark = Object.freeze({
  card: noShadow,
  button: noShadow,
  modal: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.5,
    shadowRadius: 48,
    elevation: 8,
  },
});

/**
 * Icons: Lucide outline, 1.5 px absolute stroke at every size, four sizes only: `xs` 16
 * (captions, badges, admin tables), `sm` 20 (buttons, inputs, rows, chips, sidebar), `md` 24
 * (tab bar, top bar), `lg` 28 (Like and Pass).
 */
export const icon = Object.freeze({
  strokeWidth: 1.5,
  absolute: true,
  sizes: Object.freeze({ xs: 16, sm: 20, md: 24, lg: 28 }),
});

/**
 * Icon meanings → Lucide component names (docs/design/burgundy-paper/ICONS.md). Screens ask
 * for a meaning, not a drawing: one meaning per icon (the heart is only Like; Discover is the
 * compass; Verified is the badge-check). `@vouch/ui-web` and `@vouch/ui-native` build their
 * `icons` maps from this, so web and mobile always agree.
 */
export const iconNames = Object.freeze({
  discover: 'Compass',
  feed: 'Newspaper',
  matches: 'HeartHandshake',
  chats: 'MessageCircle',
  profile: 'CircleUserRound',
  radar: 'Radar',
  gossip: 'MessagesSquare',
  events: 'CalendarDays',
  search: 'Search',
  college: 'Landmark',
  clubs: 'UsersRound',
  notifications: 'Bell',
  like: 'Heart',
  pass: 'X',
  close: 'X',
  undo: 'Undo2',
  send: 'SendHorizontal',
  game: 'Dices',
  addPhoto: 'ImagePlus',
  camera: 'Camera',
  edit: 'Pencil',
  delete: 'Trash2',
  reorder: 'GripVertical',
  save: 'Bookmark',
  create: 'Plus',
  back: 'ChevronLeft',
  next: 'ChevronRight',
  more: 'EllipsisVertical',
  filters: 'SlidersHorizontal',
  settings: 'Settings',
  logout: 'LogOut',
  joinClub: 'UserPlus',
  hostEvent: 'CalendarPlus',
  inviteCode: 'Ticket',
  download: 'Download',
  confirm: 'Check',
  read: 'CheckCheck',
  verified: 'BadgeCheck',
  pending: 'Clock',
  rejected: 'CircleX',
  info: 'Info',
  warning: 'TriangleAlert',
  safety: 'ShieldCheck',
  private: 'Lock',
  visible: 'Eye',
  hide: 'EyeOff',
  report: 'Flag',
  block: 'Ban',
  unmatch: 'UserX',
  trustedContact: 'Contact',
  quietHours: 'Moon',
  course: 'GraduationCap',
  area: 'MapPin',
  studentId: 'IdCard',
  prompts: 'Sparkles',
  priority: 'Siren',
  reports: 'Flag',
  photoReview: 'ImageIcon',
  idVerification: 'IdCard',
  bans: 'Ban',
  restrictions: 'Lock',
  rankingTests: 'FlaskConical',
  metrics: 'ChartLine',
  fairness: 'Scale',
  eventApprovals: 'CalendarCheck',
  auditLog: 'ScrollText',
  featureFlags: 'ToggleRight',
  grievances: 'Inbox',
  userLookup: 'UserSearch',
  overdueDeletions: 'CalendarX',
  lawfulRequests: 'Landmark',
  // Not in ICONS.md: the Settings → Appearance section (Phase 28, D4).
  appearance: 'Palette',
});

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
 * Colour themes: Burgundy & Paper, light and dark (both first-class). Warm neutrals (paper) and
 * one accent (burgundy), used sparingly. Keys are semantic, never literal colours. `*Text`
 * variants are for text and outlines on the theme's backgrounds; `*Soft` are badge fills.
 * The legacy keys (`secondary`, `accent`, `celebrate*`, `primaryTo`, `glass`, `line`, `glow`)
 * are kept so older code compiles; their values are neutralised (no gradients, glows or glass).
 * @typedef {{
 *   primary: string, primaryHover: string, primaryPressed: string, primaryDisabled: string, onPrimary: string,
 *   primaryText: string, primarySoft: string, primaryStrong: string,
 *   secondary: string, onSecondary: string, primaryOnSecondary: string,
 *   background: string, surface: string, surfaceRaised: string, surfaceMuted: string,
 *   border: string, borderSubtle: string,
 *   text: string, textMuted: string, textSubtle: string,
 *   success: string, successText: string, successSoft: string, onSuccess: string,
 *   warning: string, warningText: string, warningSoft: string, onWarning: string,
 *   danger: string, dangerPressed: string, onDanger: string, dangerText: string, dangerSoft: string,
 *   info: string, infoText: string, infoSoft: string, onInfo: string,
 *   focus: string, scrim: string,
 *   celebrateFrom: string, celebrateTo: string,
 *   accent: string, onAccent: string, accentSoft: string,
 *   glass: string, line: string, glow: string, primaryTo: string,
 * }} Theme
 */

/** @type {Readonly<Theme>} */
export const light = Object.freeze({
  primary: '#7B2433',
  primaryPressed: '#6A1F2C',
  primaryHover: '#72212F',
  primaryDisabled: '#C1989C',
  onPrimary: '#FFFFFF',
  primaryText: '#7B2433',
  primarySoft: '#EFE5E7',
  primaryStrong: '#7B2433',
  secondary: '#FFFFFF',
  onSecondary: '#1D1715',
  primaryOnSecondary: '#7B2433',
  background: '#FAF7F2',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  surfaceMuted: '#F2EDE5',
  border: '#887F72',
  borderSubtle: '#E6DFD4',
  text: '#1D1715',
  textMuted: '#544A42',
  textSubtle: '#6A5F57',
  success: '#2E7D4F',
  successText: '#2C784C',
  successSoft: '#E6EFEA',
  onSuccess: '#FFFFFF',
  warning: '#9A6400',
  warningText: '#946000',
  warningSoft: '#F3ECE0',
  onWarning: '#FFFFFF',
  danger: '#B3261E',
  dangerPressed: '#9A211A',
  onDanger: '#FFFFFF',
  dangerText: '#B3261E',
  dangerSoft: '#F6E5E4',
  info: '#2F6497',
  infoText: '#2F6497',
  infoSoft: '#E6ECF3',
  onInfo: '#FFFFFF',
  focus: '#7B2433',
  scrim: 'rgba(10,10,10,0.48)',
  celebrateFrom: '#7B2433',
  celebrateTo: '#7B2433',
  accent: '#7B2433',
  onAccent: '#FFFFFF',
  accentSoft: '#EFE5E7',
  glass: '#FFFFFF',
  line: '#E6DFD4',
  glow: 'rgba(0, 0, 0, 0)',
  primaryTo: '#7B2433',
});

/** @type {Readonly<Theme>} */
export const dark = Object.freeze({
  primary: '#E39AA5',
  primaryPressed: '#E7A8B2',
  primaryHover: '#E5A1AB',
  primaryDisabled: '#714E54',
  onPrimary: '#2A0A10',
  primaryText: '#E39AA5',
  primarySoft: '#3C2C2F',
  primaryStrong: '#E39AA5',
  secondary: '#1C1718',
  onSecondary: '#F4EEED',
  primaryOnSecondary: '#E39AA5',
  background: '#141011',
  surface: '#1C1718',
  surfaceRaised: '#252021',
  surfaceMuted: '#201B1C',
  border: '#7B7071',
  borderSubtle: '#312A2B',
  text: '#F4EEED',
  textMuted: '#BDB2B1',
  textSubtle: '#A19696',
  success: '#6FBF8F',
  successText: '#6FBF8F',
  successSoft: '#29322B',
  onSuccess: '#111111',
  warning: '#D9A85A',
  warningText: '#D9A85A',
  warningSoft: '#3A2E23',
  onWarning: '#111111',
  danger: '#EB8A80',
  dangerPressed: '#EE9A92',
  onDanger: '#111111',
  dangerText: '#EB8A80',
  dangerSoft: '#3D2929',
  info: '#86AEDB',
  infoText: '#86AEDB',
  infoSoft: '#2D2F37',
  onInfo: '#111111',
  focus: '#E39AA5',
  scrim: 'rgba(0,0,0,0.64)',
  celebrateFrom: '#E39AA5',
  celebrateTo: '#E39AA5',
  accent: '#E39AA5',
  onAccent: '#2A0A10',
  accentSoft: '#3C2C2F',
  glass: '#1C1718',
  line: '#312A2B',
  glow: 'rgba(0, 0, 0, 0)',
  primaryTo: '#E39AA5',
});

/** @deprecated The night theme is retired (Phase 28); `night` is now the dark theme. */
export const night = dark;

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
  ['onPrimary', 'primaryTo', 4.5],
  ['accent', 'background', 4.5],
  ['accent', 'surface', 4.5],
  ['accent', 'accentSoft', 4.5],
  ['onAccent', 'accent', 4.5],
  // Phase 28 (Burgundy & Paper, spec 2.4).
  ['textSubtle', 'background', 4.5],
  ['textSubtle', 'surface', 4.5],
  ['textSubtle', 'surfaceMuted', 4.5],
  ['textMuted', 'surfaceMuted', 4.5],
  ['text', 'surfaceRaised', 4.5],
  ['infoText', 'infoSoft', 4.5],
  ['primaryText', 'primarySoft', 4.5],
  ['primaryStrong', 'background', 3],
  ['onPrimary', 'primaryHover', 4.5],
  ['border', 'surfaceMuted', 3],
]);

/** Extra pairs per theme (none today; both themes use `CONTRAST_PAIRS`). */
export const THEME_PAIRS = Object.freeze({
  light: /** @type {readonly [keyof Theme, keyof Theme, number][]} */ ([]),
  dark: /** @type {readonly [keyof Theme, keyof Theme, number][]} */ ([]),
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
 * CSS custom properties for the web: `:root` holds the light theme and the scales; the dark
 * theme applies under `prefers-color-scheme: dark` (unless the page says `data-theme="light"`)
 * and under `data-theme="dark"`; reduced motion zeroes durations.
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
    ...Object.entries(icon.sizes).map(([k, v]) => `  --icon-${k}: ${v}px;`),
    `  --motion-fast: ${motion.fast}ms;`,
    `  --motion-base: ${motion.base}ms;`,
    `  --motion-slow: ${motion.slow}ms;`,
    `  --motion-easing: ${motion.easing};`,
    `  --touch-target: ${minTouchTarget}px;`,
  ].join('\n');
  /** @param {string} indent */
  const darkBlock = (indent) =>
    [
      `${indent}color-scheme: dark;`,
      ...colours(dark)
        .split('\n')
        .map((line) => indent + line.trim()),
      ...Object.entries(shadowDark).map(([k, v]) => `${indent}--shadow-${k}: ${v};`),
    ].join('\n');
  return [
    `:root {\n  color-scheme: light dark;\n${colours(light)}\n${scales}\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme='light']) {\n${darkBlock('    ')}\n  }\n}`,
    `:root[data-theme='dark'] {\n${darkBlock('  ')}\n}`,
    `:root[data-theme='light'] {\n  color-scheme: light;\n${colours(light)}\n${Object.entries(
      shadow,
    )
      .map(([k, v]) => `  --shadow-${k}: ${v};`)
      .join('\n')}\n}`,
    `@media (prefers-reduced-motion: reduce) {\n  :root {\n    --motion-fast: 0ms;\n    --motion-base: 0ms;\n    --motion-slow: 0ms;\n  }\n}`,
  ].join('\n\n');
}

/**
 * The "Vouch" logo, as SVG paths (traced from the owner's logo, so it needs no font): one source
 * for the web, mobile and the landing page. The letters take the theme's text colour (dark on
 * light, white on dark); the loop that stands for the "O" is solid burgundy, the theme's
 * `primary` (Phase 28, D1: no gradient). `mark` is the loop alone (favicon, app icon), drawn in
 * the light `primary` on the light `background`.
 */
export const wordmark = Object.freeze({
  viewBox: '4 404 1022 198',
  letters:
    'M100 593C92 589 93 591 55 514C17 432 12 422 12 419C12 416 12 416 32 416C50 416 52 416 55 418C57 419 60 424 70 448C78 463 87 482 91 491C94 500 99 509 100 511C108 529 110 533 111 532C112 531 139 473 153 442C165 414 163 416 187 416C208 416 210 416 209 421C208 424 193 455 162 520C126 595 130 589 122 592C115 596 106 596 100 593ZM578 594C562 590 553 585 542 575C530 562 525 551 521 533C520 522 519 419 521 417C523 416 557 416 559 417C560 418 560 431 560 470C560 526 560 531 565 539C571 548 578 553 589 556C606 560 623 551 631 536C634 530 634 530 634 474C634 443 635 418 635 417C636 416 641 416 655 416C672 416 673 416 674 418C675 420 675 436 675 475C674 528 674 531 672 539C665 566 646 585 620 593C613 595 586 595 578 594ZM766 595C766 594 762 593 758 593C727 585 701 559 694 526C683 484 703 441 741 422C775 405 813 411 842 437C850 445 850 446 836 459C830 465 824 470 823 470C822 470 819 468 815 465C794 446 766 447 747 466C726 487 726 521 747 542C766 561 794 562 816 542C819 540 822 538 823 538C824 538 830 543 836 549C849 561 849 563 844 568C835 578 816 589 803 592C797 594 769 596 766 595ZM866 590C865 587 865 421 866 418C867 416 868 416 886 416C903 416 904 416 905 418C906 419 906 431 906 451L906 482L942 482L978 482L978 450C978 424 978 418 979 417C980 416 986 416 999 416L1018 416L1018 421C1019 428 1019 587 1018 590C1017 592 1017 592 999 592C985 592 980 592 979 591C978 590 978 578 978 555L978 522L942 522L906 522L906 555C906 578 906 590 905 591C904 592 899 592 885 592C868 592 867 592 866 590Z',
  loop: 'M278 594C270 591 268 590 257 581C248 573 233 556 223 544C199 512 198 470 223 440C249 409 295 402 328 426C335 431 347 443 350 448C352 452 359 452 361 448C364 443 376 431 382 427C391 420 398 417 409 414C448 404 489 427 502 466C505 477 506 497 504 509C500 526 490 542 467 566C445 589 435 595 418 595C398 595 382 583 364 554C360 547 359 547 355 547C351 547 351 547 342 560C330 578 322 587 308 593C300 596 287 597 278 594ZM299 539C303 535 306 531 314 519C316 515 320 510 322 507C328 498 328 495 318 481C304 461 297 456 282 456C269 456 257 463 251 476C248 482 248 483 248 493C248 502 249 504 251 508C255 514 266 527 275 535C283 543 283 543 289 543C295 543 295 543 299 539ZM429 541C432 539 446 526 454 516C456 513 459 509 460 505C463 499 463 498 463 490C462 479 460 472 452 465C445 458 438 456 428 456C413 456 406 461 392 481C381 497 381 497 395 519C402 529 410 539 413 541C416 544 425 544 429 541Z',
  markViewBox: '196 396 318 214',
});
