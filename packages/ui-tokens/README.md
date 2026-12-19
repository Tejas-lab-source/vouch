# @vouch/ui-tokens

The design tokens of Vouch: **Burgundy & Paper** (Phase 28). The source of truth for the values
is `docs/design/burgundy-paper/DESIGN-SPEC.md` (colours in `theme-map.json`); this package is
where they live in code, once, for the web, mobile and the landing page.

- `light` / `dark` themes (both first-class; `themes = { light, dark }`). `night` is a
  deprecated alias of `dark`. Legacy keys (`secondary`, `accent`, `celebrate*`, `primaryTo`,
  `glass`, `line`, `glow`) are kept with neutralised values; do not use them in new code
- `type` (h1, h2, h3, body, small, label, caption), `fonts`, `fontStack` (CSS) and
  `nativeFontFamily` (the bundled font files React Native uses)
- `space` (0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64), `radius` (cards 12, buttons 8, inputs 8,
  chips pill, bubbles 14, modals 12), `shadow` / `shadowDark` (CSS) and `nativeShadow` /
  `nativeShadowDark`, `icon` (Lucide, 1.5 absolute stroke, sizes 16/20/24/28), `motion`,
  `minTouchTarget` (44 px)
- `wordmark`: the "Vouch" wordmark and heart as SVG paths
- `cssVariables()`: the tokens as CSS custom properties, for `:root`, `[data-theme='dark']`
  and `prefers-color-scheme: dark` (used by `@vouch/ui-web/styles.css` and the landing page)
- `CONTRAST_PAIRS`, `THEME_PAIRS` and `contrast()`: a test checks every text/background pair
  the components use against WCAG AA (4.5:1 for text, 3:1 for outlines and icons) in both
  themes
