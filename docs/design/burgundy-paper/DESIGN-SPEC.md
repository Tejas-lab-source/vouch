# Vouch design spec: Burgundy & Paper

Owner-approved visual direction (19 Dec 2026). It replaces the night theme (purple `#1A0F35`,
pink `#DB2777`, gold `#FFC447`) and the retired Direction E. It changes **how the app looks only**:
no API, contract, data or feature-behaviour changes, except the two owner decisions in
section 10.

Visual references are in `reference/` (rendered from the approved design canvas):

- `01-palette-components-mockups.png`: palettes, type, components, Discover and Chat (light),
  Discover (dark), admin table.
- `02-icon-system.png`: icon rules and the full icon library.
- `03-icons-in-use.png`: navigation, button states, rows, do and don't.

Where this document and a picture disagree, **this document wins**.

## 1. Principles

1. **Calm and premium.** Mostly warm neutrals (paper), one accent (burgundy), used sparingly:
   one burgundy cue per screen region (the main button, Like, Send, the active tab).
2. **No effects.** No gradients, glows, glass, neon, coloured shadows or purple. Depth comes from
   1 px borders and very soft neutral shadows. Dark mode uses borders and lighter surfaces, not
   shadows.
3. **Typography leads.** EB Garamond for display headings, Inter for everything else.
4. **Light and dark are both first-class.** Every screen must work in both.
5. **WCAG 2.2 AA.** Text ≥ 4.5:1, outlines, icons and focus ≥ 3:1, a visible focus ring, 44 px
   touch targets. Every value below has been checked against the pairs in
   `packages/ui-tokens` `CONTRAST_PAIRS` plus the new pairs in section 2.4.

## 2. Colour

The values are also in `theme-map.json` (same keys as `packages/ui-tokens` `Theme`, ready to
paste) and, in a generic shape, in `burgundy-paper.tokens.json`.

### 2.1 Surfaces and text

| Key                       | Light     | Dark      | Use                                         |
| ------------------------- | --------- | --------- | ------------------------------------------- |
| `background`              | `#FAF7F2` | `#141011` | Page background                             |
| `surface`                 | `#FFFFFF` | `#1C1718` | Cards, sheets, inputs, tab bar              |
| `surfaceRaised` **(new)** | `#FFFFFF` | `#252021` | Swipe card, modals, popovers                |
| `surfaceMuted`            | `#F2EDE5` | `#201B1C` | Their chat bubble, table header, hover fill |
| `border`                  | `#887F72` | `#7B7071` | Input and button outlines, toggle off (3:1) |
| `borderSubtle`            | `#E6DFD4` | `#312A2B` | Dividers, card hairlines (decorative)       |
| `text`                    | `#1D1715` | `#F4EEED` | Headings and body                           |
| `textMuted`               | `#544A42` | `#BDB2B1` | Secondary text, default icon colour         |
| `textSubtle` **(new)**    | `#6A5F57` | `#A19696` | Captions, timestamps, chevrons              |

### 2.2 Primary (burgundy) and status

| Key                       | Light                 | Dark               | Use                                     |
| ------------------------- | --------------------- | ------------------ | --------------------------------------- |
| `primary`                 | `#7B2433`             | `#E39AA5`          | Main button, Like, Send, my chat bubble |
| `primaryHover` **(new)**  | `#72212F`             | `#E5A1AB`          | Main button hover                       |
| `primaryPressed`          | `#6A1F2C`             | `#E7A8B2`          | Main button pressed                     |
| `primaryDisabled`         | `#C1989C`             | `#714E54`          | Disabled main button fill               |
| `onPrimary`               | `#FFFFFF`             | `#2A0A10`          | Text and icons on burgundy              |
| `primaryText`             | `#7B2433`             | `#E39AA5`          | Links, active tab icon, ghost buttons   |
| `primarySoft` **(new)**   | `#EFE5E7`             | `#3C2C2F`          | Active tab pill, selected chip fill     |
| `primaryStrong` **(new)** | `#7B2433`             | `#E39AA5`          | Toggle on, selected chip outline        |
| `success`                 | `#2E7D4F`             | `#6FBF8F`          | Solid success icon                      |
| `successText`             | `#2C784C`             | `#6FBF8F`          | Verified badge text                     |
| `successSoft`             | `#E6EFEA`             | `#29322B`          | Verified badge fill                     |
| `onSuccess` **(new)**     | `#FFFFFF`             | `#111111`          | Text on solid success                   |
| `warning` **(new)**       | `#9A6400`             | `#D9A85A`          | Solid warning icon                      |
| `warningText`             | `#946000`             | `#D9A85A`          | In-review badge text                    |
| `warningSoft`             | `#F3ECE0`             | `#3A2E23`          | In-review badge fill                    |
| `onWarning` **(new)**     | `#FFFFFF`             | `#111111`          | Text on solid warning                   |
| `danger`                  | `#B3261E`             | `#EB8A80`          | Block / Ban / Delete button             |
| `dangerPressed`           | `#9A211A`             | `#EE9A92`          | Pressed danger button                   |
| `onDanger`                | `#FFFFFF`             | `#111111`          | Text on danger                          |
| `dangerText`              | `#B3261E`             | `#EB8A80`          | Error text, Not-approved badge          |
| `dangerSoft`              | `#F6E5E4`             | `#3D2929`          | Error / rejected badge fill             |
| `info` **(new)**          | `#2F6497`             | `#86AEDB`          | Solid info icon                         |
| `infoText` **(new)**      | `#2F6497`             | `#86AEDB`          | Info badge text                         |
| `infoSoft` **(new)**      | `#E6ECF3`             | `#2D2F37`          | Info badge fill                         |
| `onInfo` **(new)**        | `#FFFFFF`             | `#111111`          | Text on solid info                      |
| `focus`                   | `#7B2433`             | `#E39AA5`          | 2 px focus ring, 2 px offset            |
| `scrim`                   | `rgba(10,10,10,0.48)` | `rgba(0,0,0,0.64)` | Modal backdrop                          |

### 2.3 Legacy keys (kept so existing code compiles; values neutralised)

| Key                  | Light              | Dark               | Use                                                |
| -------------------- | ------------------ | ------------------ | -------------------------------------------------- |
| `secondary`          | `#FFFFFF`          | `#1C1718`          | Was the purple secondary button; now = surface     |
| `onSecondary`        | `#1D1715`          | `#F4EEED`          | = text                                             |
| `primaryOnSecondary` | `#7B2433`          | `#E39AA5`          | = primaryText                                      |
| `accent`             | `#7B2433`          | `#E39AA5`          | Was gold; now = primaryText. Don't use in new code |
| `onAccent`           | `#FFFFFF`          | `#2A0A10`          | = onPrimary                                        |
| `accentSoft`         | `#EFE5E7`          | `#3C2C2F`          | = primarySoft                                      |
| `celebrateFrom`      | `#7B2433`          | `#E39AA5`          | Match screen has no gradient: = primary            |
| `celebrateTo`        | `#7B2433`          | `#E39AA5`          | = primary                                          |
| `primaryTo`          | `#7B2433`          | `#E39AA5`          | Button gradient removed: = primary                 |
| `glass`              | `#FFFFFF`          | `#1C1718`          | Glass cards removed: = surface                     |
| `line`               | `#E6DFD4`          | `#312A2B`          | = borderSubtle                                     |
| `glow`               | `rgba(0, 0, 0, 0)` | `rgba(0, 0, 0, 0)` | Glows removed: transparent                         |

### 2.4 New contrast pairs to add to the test

Add these to `CONTRAST_PAIRS` (both themes): `textSubtle`/`background` 4.5, `textSubtle`/`surface`
4.5, `textSubtle`/`surfaceMuted` 4.5, `textMuted`/`surfaceMuted` 4.5, `text`/`surfaceRaised` 4.5,
`infoText`/`infoSoft` 4.5, `primaryText`/`primarySoft` 4.5, `primaryStrong`/`background` 3,
`onPrimary`/`primaryHover` 4.5, `border`/`surfaceMuted` 3. All pass today.

### 2.5 Rules

- Burgundy (`primary`) and danger red are close in hue. **Danger always has an icon and a word**
  (Block, Ban, Delete, Not approved). Burgundy is never used for errors.
- Status colours appear only inside badges, alerts and confirmations, never as decoration.
- Categories (club categories, event categories, placeholder club logos) use **neutral**
  surfaces with an icon, not a rainbow. If a category colour is unavoidable, use one of the
  four soft status fills with its matching text colour.
- Photos are the colour. Profile cards, chat and the feed stay neutral around them.

## 3. Typography

Fonts: **EB Garamond** (headings) and **Inter** (body), both free.

- Web: `@fontsource/eb-garamond` (latin 400, 600) replaces `@fontsource/poppins`; keep
  `@fontsource/inter` (400, 500, 600, 700).
- Mobile: `@expo-google-fonts/eb-garamond` (`EBGaramond_400Regular`, `EBGaramond_600SemiBold`)
  replaces `@expo-google-fonts/poppins`; keep Inter and add `Inter_700Bold`.
- CSS stack: `'EB Garamond', Georgia, 'Times New Roman', serif` and keep the Inter stack.

| Token             | Family  | Size / line height | Weight | Use                                                          |
| ----------------- | ------- | ------------------ | ------ | ------------------------------------------------------------ |
| `h1`              | heading | 34 / 41            | 600    | Screen titles, the profile name on the full profile          |
| `h2`              | heading | 26 / 34            | 600    | Section titles, modal titles, name on the swipe card (24/28) |
| `h3` **(new)**    | body    | 18 / 26            | 600    | Card titles, settings group titles                           |
| `body`            | body    | 16 / 24            | 400    | Body text, chat messages (15/21 in bubbles)                  |
| `small` **(new)** | body    | 14 / 20            | 400    | Secondary text, list subtitles                               |
| `label`           | body    | 15 / 20            | 600    | Buttons, list titles, tabs                                   |
| `caption`         | body    | 12 / 16            | 500    | Timestamps, badges, helper text                              |

EB Garamond is used **only** for h1, h2, profile names, modal titles and the wordmark-sized
"Vouch" text. Everything functional (buttons, inputs, tables, nav labels, admin headings below
the page title) is Inter. Never set EB Garamond below 20 px.

## 4. Spacing, radius, shadow

**Spacing:** keep the 4 px grid. Scale: 0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 (add 20 and 64
to the existing `space` scale).

**Radius** (map onto the existing `radius` keys):

| Key      | Old | New                       |
| -------- | --- | ------------------------- |
| `sm`     | 8   | 4                         |
| `md`     | 12  | 8                         |
| `card`   | 16  | 12                        |
| `input`  | 16  | 8                         |
| `chip`   | 20  | 999 (pill)                |
| `bubble` | 20  | 14 (the tail corner is 4) |
| `button` | 24  | 8                         |
| `modal`  | 24  | 12                        |
| `pill`   | 999 | 999                       |

Round icon buttons (Like, Pass, Send, the composer game button) stay fully round.

**Shadows (light mode only; dark mode uses `none` plus a `borderSubtle` outline):**

| Key          | CSS                                                              | React Native                                                       |
| ------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| `card`       | `0 1px 2px rgba(29,23,21,0.05), 0 8px 24px rgba(29,23,21,0.07)`  | color `#1D1715`, offset 0/8, opacity 0.08, radius 24, elevation 2  |
| `button`     | `none`                                                           | no shadow, elevation 0                                             |
| `modal`      | `0 2px 6px rgba(29,23,21,0.06), 0 20px 48px rgba(29,23,21,0.14)` | color `#1D1715`, offset 0/20, opacity 0.14, radius 48, elevation 8 |
| dark `modal` | `0 16px 48px rgba(0,0,0,0.5)`                                    | color `#000`, offset 0/16, opacity 0.5, radius 48, elevation 8     |

Use shadows on: the swipe card, modals, sheets, popovers, toasts. Everything else is a
`borderSubtle` hairline or nothing.

## 5. Icons

See `ICONS.md` (full rules and the meaning → Lucide name map) and `reference/02` and `03`.
Short version: Lucide outline, **1.5 px absolute stroke at every size**, sizes 16 / 20 / 24 / 28
only, `currentColor`, one meaning per icon, Discover = `compass` (heart is only Like),
Verified = `badge-check`.

## 6. Components

All components keep their current APIs. Restyle only.

- **Buttons** (height 44, radius 8, label 15/600, 18 px side padding, 14 px on the icon side,
  icon 20 px, gap 8):
  - Primary: `primary` fill, `onPrimary` text, hover `primaryHover`, pressed `primaryPressed`,
    disabled `primaryDisabled` with `onPrimary` at 70% opacity. No shadow, no gradient.
  - Secondary: `surface` fill, 1 px `border`, `text`.
  - Ghost: no fill, `primaryText`.
  - Danger: `danger` fill, `onDanger` text, always with an icon.
  - Focus (every interactive element): `outline: 2px solid var(--color-focus); outline-offset: 2px`.
- **Inputs:** height 44, radius 8, `surface` fill, 1 px `border`, label 13/600 above. Focus:
  border `primaryStrong` plus a 3 px `primarySoft` outer ring. Error: border `dangerText` plus
  message in `dangerText` with a `circle-x` 16 icon.
- **Six-digit code input:** 6 boxes, 48 × 56, radius 8, `border`, active box `primaryStrong`.
- **Chips / interests:** pill, height 32, 1 px `border`, `text`. Selected: `primarySoft` fill,
  1 px `primaryStrong` outline, `primaryText`, `check` 14 icon before the label.
- **Status badges:** pill, height 22–24, soft fill + matching text + 16 px icon + a word.
  Verified = `successSoft`/`successText`/`badge-check`; In review = warning/`clock`;
  Not approved = danger/`circle-x`; Info = info/`info`.
- **Toggles:** 44 × 26 track. On: `primaryStrong` track, white knob. Off: 1.5 px `border`
  outline, `border`-coloured knob.
- **Cards:** `surface`, 1 px `borderSubtle`, radius 12, no shadow (except the swipe card).
- **Swipe card:** `surfaceRaised`, radius 12, `card` shadow (light), photo top ~60%, progress
  segments on the photo, then name (EB Garamond 24/600) with the Verified badge, course line
  (`graduation-cap` 16 + `textMuted`), one prompt (label `textSubtle` 12/600, answer 15/21),
  interest chips. Below the card: Pass (64 round, `surface`, 1.5 px `border`, `x` 28) and Like
  (64 round, `primary`, `heart` 28 in `onPrimary`), 20 px apart, plus a small Undo (48).
- **"It's a match":** a modal on `surfaceRaised` (no gradient, no purple). Title in EB Garamond
  `h1`, the two round photos with a small `primary` heart between them, "Send a message"
  (primary) and "Keep discovering" (secondary).
- **Chat bubbles:** mine = `primary` fill, `onPrimary` text, radius 14 with the bottom-right
  corner 4; theirs = `surfaceMuted`, `text`, bottom-left corner 4. Meta ("Delivered",
  "Read 4:12 pm") 11 px `textSubtle`. Safety line under the header: `surfaceMuted` band,
  12 px `textMuted`, `shield-check` 14.
- **Chat game card:** `surface`, 1 px `borderSubtle`, radius 8, `dices` 16 in `primaryText`,
  Play (primary, small) and Not now (secondary, small).
- **List rows / settings rows:** height 52, 20 px icon in `textMuted`, label 15 `text`,
  value 14 `textMuted`, `chevron-right` 20 in `textSubtle`, `borderSubtle` dividers.
- **Modals:** `surfaceRaised`, radius 12, `modal` shadow, `scrim` backdrop, title EB Garamond
  20/26, body 14/20 `textMuted`, actions right-aligned (Cancel secondary, then the action).
- **Toasts:** `surfaceRaised`, 1 px `borderSubtle`, `modal` shadow, 20 px status icon in the
  status text colour, `text` message, `x` close button.
- **Tabs (segmented):** underline style: label 15/600, active `text` with a 2 px `primary`
  underline, inactive `textMuted`.
- **Empty states:** a 24 px icon in a 48 px `surfaceMuted` circle, h3 title, small
  `textMuted` line, optional secondary button. No illustrations of buildings.
- **Skeletons:** `surfaceMuted` blocks, a subtle opacity pulse; none under reduced motion.

## 7. Navigation

- **Mobile tab bar** (decision D2): five tabs, Discover, Feed, Matches, Chats, Profile. Height
  72 including labels, `surface` with a `borderSubtle` top line. Active: a 64 × 32
  `primarySoft` pill behind the 24 px icon, icon `primaryText`, label 12/600 `text`. Inactive:
  icon and label `textMuted`, label 12/500. Unread badge: `primary` with `onPrimary` 10/700
  text and a 2 px `surface` ring. Radar, Gossip, Events and Search move into Feed as a
  "Campus" row of four entry points at the top of the Feed.
- **Desktop sidebar:** all nine items in today's order, 20 px icons, 44 px rows, radius 8.
  Active: `primarySoft` fill, `primaryText` icon, label 15/600 `text`. Hover: `surfaceMuted`.
  Settings and Log out at the bottom under a divider.
- **Top bar:** height 56, `surface`, `borderSubtle` bottom line, back = `chevron-left`, overflow =
  `ellipsis-vertical` (holds Report and Block on profiles and chats), 24 px icons in 44 px
  targets.
- **College chip** ("Your College → …"): `surfaceMuted` pill, `graduation-cap` 16, 13/500
  `textMuted`. No gold border.

## 8. Admin console

Same tokens, **light mode by default**, dense:

- Table text 13 px, row height 44, header `surfaceMuted` 12/600 `textMuted`, `borderSubtle`
  row dividers, no zebra stripes. Status in badges. Monospace IDs at 12 px.
- Row actions: small (28 high) buttons: Open (ghost), Warn (secondary), Ban (`dangerSoft` fill
  - `dangerText`); destructive ones confirm in a modal with a danger button.
- Sidebar: 210 px, grouped by the existing section tags (identity, safety, discovery, gossip,
  events, clubs, admin) as small 11/600 uppercase `textSubtle` group labels; 16 px icons from
  the admin set in `ICONS.md`.
- Page title in EB Garamond 22/600; everything else Inter.

## 9. Landing page and logo

- The landing page uses the same tokens (light by default, dark with `prefers-color-scheme`).
  Paper background, EB Garamond hero headline, burgundy primary button, Inter body.
- Remove the purple night background, gold highlight words, fairy-light glows and gradient
  CTA. The highlighted phrase in the headline ("you haven't met yet") becomes `primaryText`
  italic EB Garamond, no underline swoosh.
- Illustrations (`apps/landing/art/*.webp`, `docs/design/art/characters.webp`) are night-purple
  artwork. Show them inside framed cards (radius 12, `borderSubtle`) rather than full-bleed,
  until the owner replaces them (decision D3).
- **Wordmark** (decision D1): keep the traced letterforms. Letters use `text`; the loop uses
  solid `primary` (no blue-to-teal gradient). `mark` (favicon, app icon): solid `primary` loop
  on `background`.

## 10. Owner decisions (put these in the Phase Start Plan; recommended option first)

- **D1 Logo loop:** (a) solid burgundy, recommended; (b) keep the blue-to-teal gradient.
- **D2 Mobile tabs:** (a) five tabs plus a Campus row in Feed, recommended; (b) keep all nine.
- **D3 Illustrations:** (a) keep the current art framed in cards for now, recommended;
  (b) remove the illustrations until new art matching Burgundy & Paper exists.
- **D4 Theme setting:** (a) Settings → Appearance with System / Light / Dark, default System,
  stored on the device, recommended; (b) follow the system only, no setting.

## 11. Out of scope

No API, contract, database, flag or copy changes (except labels needed for the theme setting
and the Campus row); no new features; no changes to moderation, verification or matching logic.
