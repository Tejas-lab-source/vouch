# Prompt for Claude Code: Phase 28, visual redesign (Burgundy & Paper)

The owner pastes the block below into a new Claude Code session in this repository.

---

Phase 28 — Visual redesign: Burgundy & Paper.

The owner has approved a new visual direction. The full spec is in `docs/design/burgundy-paper/`:

- `DESIGN-SPEC.md`: the source of truth for colours (light and dark), type, radius, shadows,
  components, navigation, admin, landing page and logo, plus owner decisions D1–D4.
- `ICONS.md`: icon rules, the meaning → Lucide map and the icon replacements.
- `theme-map.json`: every colour for `packages/ui-tokens` `Theme`, light and dark, with the
  existing key names (contrast already checked against `CONTRAST_PAIRS`).
- `burgundy-paper.tokens.json`: the same palette in a generic token shape (reference).
- `vouch-icons.reference.jsx.txt`: a reference sketch of an icon wrapper (do not copy it in as a
  new component; fold the rules into the existing `Icon` / `IconButton`).
- `reference/*.png`: pictures of the approved design. Where a picture and `DESIGN-SPEC.md`
  disagree, the spec wins.

Goal: the whole product (web app, mobile app, admin console, landing page) looks like the spec in
light and dark mode. This is a visual change only: no API, contract, database, flag or
behaviour changes, except decisions D2 (mobile tabs) and D4 (theme setting) if the owner
approves them.

Follow `CLAUDE.md` and Part A of `docs/ROADMAP.md`. Start by reading the spec folder, then audit
the code (`packages/ui-tokens`, `packages/ui-web`, `packages/ui-native`, `apps/web`,
`apps/mobile`, `apps/admin`, `apps/landing`), including every hard-coded colour and every
gradient, glow, glass and Poppins reference outside `packages/ui-tokens`. Then send me a
**Phase 28 Start Plan** and STOP. The plan must:

1. List the stages below with the files each one touches.
2. Ask me decisions D1–D4 from `DESIGN-SPEC.md` section 10, recommended option first.
3. List any contradiction between the spec and the code, with your recommendation.

Stages (one commit per stage, branch `claude/phase-28-burgundy-paper` from `origin/main`):

- **28A Tokens.** `packages/ui-tokens/src/index.js`: real `light` and `dark` themes from
  `theme-map.json` (new keys included), `themes = { light, dark }`, `night` kept as a deprecated
  alias of `dark`; type (add `h3`, `small`), radius, space (add 20 and 64), CSS and native
  shadows (dark: none), `icon` = `{ strokeWidth: 1.5, absolute: true, sizes: { xs: 16, sm: 20,
md: 24, lg: 28 } }`; `cssVariables()` emits light on `:root`, dark under
  `@media (prefers-color-scheme: dark)` and `[data-theme="dark"]`, and light under
  `[data-theme="light"]`; `color-scheme: light dark`. Add the new contrast pairs (spec 2.4) and
  run the contrast test for both themes. Update `packages/ui-tokens/test`.
- **28B Fonts.** EB Garamond replaces Poppins: `@fontsource/eb-garamond` (latin 400, 600) in
  `packages/ui-web/fonts.css`; `@expo-google-fonts/eb-garamond` in `apps/mobile`
  (`AppRoot.jsx`, `nativeFontFamily`); add Inter 700; remove the Poppins packages.
- **28C Theme switching.** Web and admin: `data-theme` on `<html>`, set before first paint (no
  flash). Mobile: `useTheme()` in `packages/ui-native/src/theme.js` follows `useColorScheme()`
  plus the stored preference. If D4 = (a): Settings → Appearance (System / Light / Dark), stored
  on the device. Admin defaults to light.
- **28D Icons.** Apply `ICONS.md`: `Icon` and `IconButton` in both kits use 1.5 absolute stroke
  and the four sizes; one meaning → icon map shared by web and native; make every replacement in
  the "Current code → new icon" table across all apps; emoji in UI chrome become icons.
- **28E Shared components.** Restyle `@vouch/ui-web` (`components.css`, `feed.css`,
  `styles.css`) and `@vouch/ui-native` per spec section 6. Remove every gradient, glow, glass
  surface and coloured shadow. No component API changes.
- **28F App screens.** `apps/web` and `apps/mobile`: navigation (spec section 7, D2), Discover
  deck and full profile, It's a match, Matches, Chats and chat (bubbles, games, safety line),
  onboarding (all 12 steps), My profile, College Hub, Clubs and club pages (neutral placeholder
  logos, spec 2.5), Feed, Events, Radar, Gossip, Search, Settings, Safety centre, privacy notice,
  grievance and appeals, and empty, loading and error states.
- **28G Admin console.** `apps/admin` per spec section 8.
- **28H Landing page, logo and app icon.** `apps/landing` per spec section 9; wordmark per D1
  in `packages/ui-tokens` (`wordmark`) and both `Wordmark` components; mobile icon, splash and
  status-bar colours in `apps/mobile/app.config.js`; illustrations per D3.
- **28I Screenshots, docs and report.** Before and after screenshots of the same screens in light
  and dark (`pnpm --filter @vouch/web design:shots`, extended to dark and to the admin console)
  into `docs/design/screenshots/burgundy-paper/`; rewrite `docs/design/design-system.md` for
  Burgundy & Paper (Direction E and night marked retired); update `docs/PROGRESS.md` and
  `CHANGELOG.md`; completion report `docs/phases/phase-28-burgundy-paper-completion-report.md`;
  one PR "Phase 28: Burgundy & Paper redesign", not merged.

Done means all of these:

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format:check`, `pnpm contracts:check` and
  `pnpm check:boundaries` pass, and CI is green.
- The contrast test passes for every pair in both themes.
- Outside `docs/` and `CHANGELOG.md`, nothing matches
  `#DB2777|#FFC447|#1A0F35|#FF85B3|#FF4D8D|#C81E68|Poppins|linear-gradient|radial-gradient`
  (the one allowed exception is the logo loop if D1 = (b); list any other exception you need in
  the report).
- Every interactive element has a visible focus ring and a 44 px target.
- Screenshots of every screen above exist in light and dark.

Stop and ask me if the spec contradicts itself or the code, or if a change would alter
behaviour, an API or a contract. Wait for "Approved: start Phase 28" before writing code.
