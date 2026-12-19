# Phase 28 — Visual redesign: Burgundy & Paper: completion report

Branch `claude/phase-28-burgundy-paper`, one pull request "Phase 28: Burgundy & Paper redesign",
not merged. Spec: `docs/design/burgundy-paper/` (`DESIGN-SPEC.md`, `ICONS.md`,
`theme-map.json`). Owner decisions D1–D4 were all (a), and conflicts C1–C8 were accepted as
recommended (`docs/PROGRESS.md`, "Phase 28 run"). The checkpoint after 28E was sent; the owner
replied "Continue Phase 28".

No API, contract, database, flag or matching/moderation/verification change. The only copy added
is the two allowed sets: the Appearance setting (28C) and the Campus row, plus the label for the
chat ⋮ menu ("More options", en + hi).

## Commits

| Stage                   | Commit               | Summary                                                                              |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------------ |
| 28A Tokens              | `be830c1`            | Light and dark themes, new keys, contrast pairs; `night` kept as an alias of `dark`  |
| 28B Fonts               | `ce4ecc7`            | EB Garamond replaces Poppins (web `@fontsource`, mobile `@expo-google-fonts`)        |
| 28C Theme switching     | `cc8df6f`            | Settings → Appearance (System / Light / Dark), saved on the device                   |
| 28D Icons               | `50b9973`            | One meaning → icon map in tokens and both kits, sync test; chrome emoji → icons (C1) |
| 28E Shared components   | `8b03d76`            | ui-web and ui-native restyled per spec section 6; no gradients, glows or glass       |
| Checkpoint spec         | `c16ff38`, `21249bc` | Light/dark checkpoint shots (design run, not CI)                                     |
| 28F App screens         | `d31dfae`            | Web and mobile screens, five tabs + Campus row, chat ⋮ menu, bubbles, match moment   |
| 28G Admin               | `b41eebc`            | Always light; grouped 210 px sidebar with icons; dense tables; small row actions     |
| 28H Landing, logo, icon | `40055d8`            | Landing on tokens with framed art; solid burgundy loop; favicon, app icon, OG image  |
| 28I Screenshots, docs   | this commit          | Light and dark tour of every screen, design system rewrite, changelog, this report   |

## Done criteria

| Criterion                                                                                    | Result                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`, `typecheck`, `test`, `format:check`, `contracts:check`, `check:boundaries` pass | Pass locally (see "Checks"); CI result in the PR                                                                                                   |
| Contrast test passes for every pair in both themes                                           | Pass (`packages/ui-tokens/test/tokens.test.js`, `CONTRAST_PAIRS` × light and dark)                                                                 |
| Retired values absent outside `docs/` and `CHANGELOG.md`                                     | Pass: the grep returns nothing (see "Retired values")                                                                                              |
| Visible focus ring and 44 px target on every interactive element                             | Global `:focus-visible` ring (2 px `focus`, 2 px offset); targets 44 px (exceptions: none; the admin row actions draw 28 px with a 44 px hit area) |
| Screenshots of every screen in light and dark                                                | `docs/design/screenshots/burgundy-paper/` (see "Screenshots")                                                                                      |

## Retired values

`#DB2777|#FFC447|#1A0F35|#FF85B3|#FF4D8D|#C81E68|Poppins|linear-gradient|radial-gradient` matches
nothing in `apps/`, `packages/` or `scripts/` (case-insensitive). The list itself moved to
`docs/design/burgundy-paper/retired-styles.txt`; the token test reads it and checks the generated
CSS and the wordmark tokens, so the guard stays without naming the values in code. No exception
was needed for the logo loop (D1 = (a)).

## What changed, by area

- **Tokens (28A):** `light` and `dark` per spec section 2 (new keys `surfaceRaised`, `textSubtle`,
  `primaryHover`, `primarySoft`, `primaryStrong`, `warning`, `info*`, `on*`). Legacy keys kept but
  neutral (`secondary` = surface, `accent` = primaryText, `glass` = surface, `line` =
  borderSubtle) so no component API changed. Shadows only in light mode.
- **Theme (28C, D4):** web sets `data-theme` on `<html>` from `localStorage`; mobile applies the
  AsyncStorage choice before the first screen and now follows the system
  (`userInterfaceStyle: 'automatic'`; it was pinned to dark). Admin is always light (C6).
- **Icons (28D, C1):** `iconNames` (71 meanings + `appearance: 'Palette'`) mirrored by `icons` in
  `@vouch/ui-web` and `@vouch/ui-native`, with a test that keeps all three equal.
- **Components (28E):** buttons 44 px radius 8, inputs with the burgundy focus ring, flat cards,
  raised modals/sheets/toasts, success-green Verified badge, pill chips, 52 px rows, empty states
  with an icon in a circle, solid wordmark loop, framed art.
- **Screens (28F):** paper sign-in with framed art (C5); surface header and tab bar; five tabs and
  a Campus row on mobile and phone-width web (D2, C4); icon empty states (C7); chat ⋮ menu with
  Report, Block and Download (C3) on web and mobile; flat bubbles; plain match moment; raised
  swipe card; no Undo button existed (C2).
- **Admin (28G):** spec section 8.
- **Landing, logo, icon (28H):** spec section 9; the mobile app gets an icon for the first time
  (`apps/mobile/assets/icon.png`, the burgundy loop on paper) and paper/dark splash colours.

## Exceptions and notes for the owner

1. **Appearance icon:** `ICONS.md` has no entry for the theme setting; it uses `Palette`
   (`appearance` in the map).
2. **Double-tap bursts kept:** the short burst symbols on double-tap (like, Interested, ☕) are
   feedback, not chrome, so they stay (C1).
3. **Additive component props:** `EmptyState` takes an optional `icon` (C7) and native `Text` adds
   the `h3` and `small` variants. Existing call sites are unchanged.
4. **Text-card colours:** `GRADIENTS` in ui-native and the `.v-gradient-card--0..4` classes keep
   their names but now pick one of five tinted theme colours by seed instead of a gradient.
5. **No full-profile screen exists:** the profile opens inside the swipe card, so C3's ⋮ menu is
   on the chat header only; the card keeps its visible Report/Block line, as C3 says.
6. **Match moment:** the night-fest backdrop is removed (plain `surfaceRaised` screen per spec).
7. **Illustrations:** still the night-purple art, shown in framed cards until new art exists (D3).
   `hero-tall.webp` is no longer used by the landing page (one framed picture at every width).
8. **e2e specs:** `chat.spec`, `admin.spec` and the design tours open the chat ⋮ menu before
   Report/Block. No test was skipped or weakened.
9. **Before screenshots:** the night theme had one look for every system setting, so its light
   and dark "before" shots are the same set.

## Checks

Run on the branch head before the PR:

- `pnpm lint`: pass
- `pnpm typecheck`: pass
- `pnpm test`: 1,593 tests pass. In one full local run,
  `apps/api/test/modules/chat/games-decks.integration.test.js` failed once (a newly created prompt
  was not on the list page sorted by skips). It passes when run alone, and Phase 28 changes no API
  code, so it is a pre-existing ordering flake. It is left as is (not skipped).
- `pnpm format:check`: pass
- Web end-to-end (CI): the first run on the PR found two accessibility failures that the new
  styles caused, and a follow-up commit fixed both:
  - An icon-only `Badge` had an `aria-label` but no role; a labelled badge now has `role="img"`.
  - The story viewer title had picked up the global dark heading colour on its dark background;
    it now inherits white, in Inter 600.
- `pnpm contracts:check`: pass ("Generated contracts are up to date")
- `pnpm check:boundaries`: pass (no dependency violations)

## Screenshots

`docs/design/screenshots/burgundy-paper/`:

- `light/` and `dark/`: the tour of every screen (web desktop and phone, web onboarding, admin
  console, landing page, mobile app via its Expo web export at 390 × 844).
- `before/`: the same tour on the night theme (pre-Phase 28).
- `index.md` lists every shot.

## Waiting for

"Approved: Phase 28 complete".
