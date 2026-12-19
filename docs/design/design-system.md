# Vouch design system

**Burgundy & Paper** (owner-approved, Phase 28, 19 Dec 2026). Calm and premium: warm neutrals
(paper) and one accent (burgundy), used sparingly. Light and dark are both first-class. This
file is the summary; the full values, component specs and rationale are in
`docs/design/burgundy-paper/DESIGN-SPEC.md` (with `ICONS.md` and `theme-map.json`). Where an
older board in this folder disagrees, the spec wins.

**Retired:** Direction E (red/pink/cream, Poppins, the heart wordmark) and the night theme
(purple `#1A0F35`, pink `#DB2777`, gold `#FFC447`, gradients, glows, fairy lights). The retired
values are listed in `burgundy-paper/retired-styles.txt`; outside `docs/` and `CHANGELOG.md`
nothing may use them (the token test enforces it for the generated CSS and the wordmark).

Every value lives in code in one place, `packages/ui-tokens/src/index.js`, which feeds the web
CSS variables (`@vouch/ui-web/styles.css`), the native theme (`@vouch/ui-native` `useTheme()`),
the admin console and the landing page. To change the brand, change the tokens.

## Colours

Two themes, `light` and `dark` (`night` remains only as a deprecated alias of `dark`).

| Role           | Token           | Light     | Dark      |
| -------------- | --------------- | --------- | --------- |
| Page           | `background`    | `#FAF7F2` | `#141011` |
| Card, sheet    | `surface`       | `#FFFFFF` | `#1C1718` |
| Swipe card     | `surfaceRaised` | `#FFFFFF` | `#252021` |
| Muted fill     | `surfaceMuted`  | `#F2EDE5` | `#201B1C` |
| Outline (3:1)  | `border`        | `#887F72` | `#7B7071` |
| Hairline       | `borderSubtle`  | `#E6DFD4` | `#312A2B` |
| Text           | `text`          | `#1D1715` | `#F4EEED` |
| Secondary text | `textMuted`     | `#544A42` | `#BDB2B1` |
| Captions       | `textSubtle`    | `#6A5F57` | `#A19696` |
| Burgundy       | `primary`       | `#7B2433` | `#E39AA5` |
| Selected fill  | `primarySoft`   | `#EFE5E7` | `#3C2C2F` |
| Focus ring     | `focus`         | `#7B2433` | `#E39AA5` |

Status colours (success, warning, danger, info, each with `Text`, `Soft` and `on…`) are in the
spec, section 2.2. One burgundy cue per screen region: the main button, Like, Send, the active
tab. Legacy keys stay for compatibility but are neutral: `secondary` = `surface`, `accent` =
`primaryText`, `glass` = `surface`, `line` = `borderSubtle`.

**Theme choice (D4):** Settings → Appearance offers System / Light / Dark (default System),
saved on the device. The web sets `data-theme` on `<html>`; mobile follows the system
(`userInterfaceStyle: 'automatic'`) unless overridden. **The admin console is always light**
(C6, `data-theme="light"`, no setting).

### Accessibility (WCAG 2.2 AA)

Text ≥ 4.5:1; outlines, icons and focus ≥ 3:1; every pair in `CONTRAST_PAIRS` is tested in both
themes (`packages/ui-tokens/test/tokens.test.js`). A 2 px focus ring with a 2 px offset on every
interactive element; 44 px targets everywhere (row actions in the admin table are drawn 28 px
high with a 44 px hit area). Nothing relies on colour alone; motion is off under reduced motion.

## Typography

EB Garamond (600) for display: h1 34/41, h2 26/34, profile names (24/28 on cards), modal titles
20/26, the admin page title 22. Inter for everything else: h3 18/26 600, body 16/24, small 14/20,
label 15/20 600, caption 12/16 500. Never EB Garamond below 20 px. Both fonts are self-hosted
(`@fontsource`, `@expo-google-fonts`).

## Spacing, radius and shadows

- Spacing: the 4 px scale in the tokens.
- Radius: buttons and inputs 8, cards 12, modals and the swipe card 16, chips and pills 999,
  chat bubbles 16 with the tail corner 4.
- Shadows (light only): the swipe card and modals/sheets/popovers/toasts, very soft and neutral.
  Buttons and plain cards have none. Dark mode uses borders and lighter surfaces instead.

## Components

- **Buttons:** 44 px, radius 8. Primary burgundy (hover/pressed/disabled tokens); secondary on
  `surface` with an outline; ghost in `primaryText` with a `primarySoft` hover; danger red.
  Round Pass/Like buttons are 64 px (44 px ghost round buttons).
- **Inputs:** `surface`, outline `border`, focus = `primaryStrong` border plus a 3 px
  `primarySoft` ring; errors in `dangerText` with an icon.
- **Cards:** `surface` with a hairline, no shadow; the swipe card is `surfaceRaised` with the card
  shadow. **Modals/sheets/toasts:** `surfaceRaised`.
- **Chips:** pills on `surface` with an outline; selected = `primarySoft` fill and
  `primaryStrong` outline. **Verified** badge in the success colours.
- **List rows:** 52 px. **Empty states:** a 48 px icon in a `surfaceMuted` circle (C7).
- **Chat:** my bubbles `primary`, theirs `surfaceMuted`, meta 11 px `textSubtle`. Report, Block
  and Download sit behind a ⋮ menu in the chat header (C3); the swipe card keeps its visible
  Report/Block line.
- **Navigation (D2, C4):** mobile and web at phone widths show five tabs (Discover, Feed,
  Matches, Chats, Profile) on a `surface` bar with the active tab in `primaryText`; a Campus row
  in Feed opens Radar, Gossip, Events and Search. The desktop rail keeps all nine.
- **Text-only posts:** tinted cards (`primarySoft`, `surfaceMuted`, `warningSoft`,
  `successSoft`, `infoSoft`) chosen deterministically by seed; no gradients.

## Icons

Lucide outline, 1.5 px absolute stroke, four sizes only (16, 20, 24, 28). One meaning → icon map
(`iconNames` in the tokens, `icons` in both UI kits; tested to stay in sync), listed in
`burgundy-paper/ICONS.md`. Emoji never appear in UI chrome (C1); what people type, reaction emoji
and the short double-tap burst stay. The Appearance row uses `Palette`.

## Logo and illustrations

The traced wordmark: letters in `text`, the loop in solid `primary` (D1, no gradient). The mark
(favicon, mobile app icon) is the burgundy loop on the light `background`. The existing
illustrations are night-purple art; until new art exists they are shown in framed cards
(radius 12, `borderSubtle`, `surfaceMuted` behind), never full-bleed and never behind text (D3, C5).

## Radar (Phase 18)

Rings, not a map. The Radar screen draws three concentric rings labelled **Very close**, **Nearby** and
**Around** in `--color-border-subtle`, with a person as a dot in the primary colour at the angle the server
gives, inside the ring of their band. A slow sweep animates behind the rings and is **removed** when the person
asks for reduced motion (`prefers-reduced-motion` on the web, the system setting on mobile). Dots are buttons of at
least 44 px with a full label ("name, age, band"); a **List view** shows the same people for screen readers and
anyone who prefers it. Copy never shows a number of metres or kilometres, a count of people, an arrow or a map.
Headings use EB Garamond, body text Inter. The Radar tab uses its icon from `ICONS.md`; the card in the sheet is the normal
profile card plus a band chip and "Active recently". Strings are the `radar.*` keys in `packages/i18n`.

## Product rules the design does not change

- Sign-in is college email only (no "Continue with Google").
- No "Online" or "Typing…" indicators; at most the coarse "Active recently".
- Photos: at least 2, at most 6.
- Read receipts are off by default.
- Only fields that exist in our data are shown.
- Report and Block are reachable on every profile and chat.
- Radar shows rings only: never a map, a distance, a number of people or a direction.

## Gossip (Phase 19)

A text-only tab with the tab name from `GOSSIP_DISPLAY_NAME` (default "Gossip") and the gossip icon (`MessagesSquare`; Phase 28 replaced the ☕ glyph in chrome). The tab, the feed cards and the settings row appear only while `gossip.v1` is on.

- **Cards** carry a nickname, an age ("3h"), the text and the five reactions (😂 🔥 😮 ☕ 👀) with counts; there is no avatar, no author and no comment box. The card in the club feed has its own tint and the label "☕ Gossip" so it never looks like a club post.
- **Composer:** tappable nickname chips, a character counter, live hints that name the rule (never the word), and a "Checking your post…" state. Results say which rule to fix; self-harm and sexual-violence posts get a kind support screen with helplines from configuration.
- **Consent** is a one-time screen with the exact line "Anonymous to students. Not anonymous to Vouch. Threats and illegal content will be acted on and may be shared with authorities." and a DRAFT marker until a lawyer approves it.
- Targets are 44 px or more, reactions are real buttons with `aria-pressed` and counts in their names, and nothing relies on colour alone.

## Private / public profiles (Phase 20)

Theme tokens only (no new colours; originally Direction E, now Burgundy & Paper). **Choice screen:** two full-width option cards (Public, Private), none
preselected, each with a one-line example ("What others see"); Private shows a lock and, when unavailable, the reason
and how to fix it under the cards. **Preview card:** the normal card with one cover photo, the name, age, college and
badge, and a muted note "🔒 N more photos and details unlock when you match" (no field names). **Settings → Privacy:**
the two options, a checklist of preview details, a cover picker that offers only eligible photos, and "See as others
see you", which renders the server's own preview. Radios and checkboxes have visible labels, 44 px targets and
`aria` state; the teaser is a `note` role. Strings are `privacy.*`, `card.locked.*` in `packages/i18n` (English and Hindi).

## People Search (Phase 21)

Theme tokens only (no new colours; originally Direction E, now Burgundy & Paper). **Search tab:** a search field labelled "First name" (hint: at least 3
letters) and a "Filters" button that opens a panel (college, graduation year, course, age from and to, home state,
interests as toggle chips, at most five). Chosen filters appear as removable chips ("Remove …" in the accessible name)
with "Clear filters". Under the minimum the field shows the hint "Enter at least 3 letters of a first name, or choose
at least 2 filters." before any request. **Results** are the normal card (a private profile shows its preview card with
the lock teaser) with one action: **Like**, which becomes **Liked** at once, or **Matched · Open chat** for a match; no
count, rank, reason or "why" anywhere. Public results may carry a "Batch of 2027" chip. **States:** empty ("No one
found", identical whatever the reason), limit reached, restricted ("not available for you right now", a support link),
offline, error with retry. **Choice** (onboarding last screen, Settings → Privacy and the first visit to the tab): three
radios, Nobody / My college / All colleges, none preselected, each with a one-line explanation; the one-time prompt for
existing people has "Not now". Radios and chips are real controls with `aria` state, 44 px targets and visible labels.
Strings are `search.*`, `onboarding.search.*` in `packages/i18n` (English and Hindi).

## Chat games (Phase 22)

Theme tokens only (no new colours; originally Direction E, now Burgundy & Paper). A **Games** button in the conversation composer opens a picker (nine games, a
Campus Edition tab for people at the same college, a "Flirty" level shown only when both people turned it on). Everything
else is a **game card** in the thread: invite (Accept / "Maybe later"), prompt (Skip, End game), reveal, ended (a neutral
"Game ended", never "you lost", "expired" or a score). A **game bar** under the header shows the open game with an
**End game** button. Every card has **Report**, which opens the chat report dialog. Choices are real radio or button
controls with `aria` state, 44 px targets and visible labels; focus moves to the new card; motion (card reveal, emoji
bounce) is off under `prefers-reduced-motion`. Settings has **Flirty games** and **Game suggestions** switches. Strings
are `games.*` in `packages/i18n` (English; Hindi in `hi-games.js`, flagged for native-speaker review).

## Events (Phase 23)

Theme tokens only (no new colours; originally Direction E, now Burgundy & Paper). The **Events** tab (flag `events.v1`) lists upcoming events as cards (emoji and
title, time, **area and city** only, cost chip, host badge chip, women-only and alcohol chips, "N verified students going")
under sections Today / This weekend / This week / Later, with filters (category, free, women-only, my college) and **My
events** (Going, Requested, Hosting, Past). The detail shows the house rules, the host (badge and average rating), the
server's payment notice on paid events, **Share my plan** (area and city, never the address), emergency numbers and Report
(event or host). A high-risk event opens a **safety tips** sheet before the first request (checkbox, then Continue). For a
private venue the address is **not on the page**: an approved guest or the host sees a "Show the address" button from three
hours before the start; the address appears only after pressing it, with its end time, and disappears when the screen
closes (never cached). Hosts get **Manage event** (bulk approve or decline, guests, mark who came, cancel), a creation form
(no phone numbers, links or payment IDs) and a host application with the Host Agreement (DRAFT). After an event the guest
sees **Rate the host** (1 to 5 stars, up to three tags). Controls are real radios, checkboxes and buttons with `aria`
state, 44 px targets and visible labels; sheets close with the system back gesture. Strings are `events.*` in
`packages/i18n` (English; Hindi in `hi-events.js`, flagged for native-speaker review).

## Feed redesign (Phase 25)

Theme tokens only (built on the night look; restyled to Burgundy & Paper in Phase 28: burgundy
story rings, tinted text cards, no gradients). Behind the flag `feed.v2`.

- **Layout (web):** the columns follow the width the feed actually has (CSS container queries,
  because the app's own navigation already takes part of the window): three columns when the
  feed area is ≥1120 px — a slim left rail (Saved, All events, Gossip), a centre column of about
  600 px with **no boxes**, cards separated by hairlines, and a sticky right rail (Happening today,
  Clubs to follow, Trending Tea ☕); two columns at ≥820 px (the left rail folds away, as on a
  1280 px laptop with the app navigation); one column on phones. The college name appears once in a card's meta
  line, never repeated as "College · Only for College".
- **Stories:** round rings in a scrolling row; a solid burgundy ring while unseen, a muted
  ring once opened (seen state stays on the device). The visible label is the accessible name,
  with ", new" added for screen readers. The viewer is a full-screen dialog with progress bars,
  Previous / Next / Pause buttons, arrow keys and Escape; it auto-advances (web) unless reduced
  motion or paused; on mobile it never auto-advances.
- **Tabs:** For You · Events · Clubs · Gossip as a sticky `role=tablist` with roving focus
  (arrows, Home, End). Gossip only with `gossip.v1`; Events with `events.v1` or club events.
- **Card anatomy:** header (club logo, club link, Official badge, meta, Follow, "More actions
  for this post") → media (swipe carousel with dots, aspect from the first image clamped
  4:5–5:4 and its dominant colour behind it; or a date-badge hero for events; or the text on a
  deterministic tinted card for text-only posts) → action row (Interested 🔔 for events, Like ♥,
  Share; Save on the right) → "N likes" (a count, never who) → caption (two lines, "more") →
  links with their domain → "Edited".
- **Double-tap:** like (updates), Interested (club events), open the event sheet (student
  events), ☕ (gossip). Each shows a short burst (none under reduced motion) and has a button
  that does the same.
- **Pending profiles:** Like, Follow, Interested, reactions and joining look disabled
  (`aria-disabled`, 50 % opacity) but still take a press, which shows "Complete your profile to
  …". Save, Hide and Report stay normal.
- **Feedback:** "New posts ↑" pill (checks every 60 s), pull to refresh, infinite scroll with a
  "Load more" button fallback, optimistic likes/saves/follows that roll back with a note.
- **Strings:** `newFeed.*` in `packages/i18n/src/en-feed.js` (Hindi in `hi-feed.js`, flagged for
  native-speaker review). Components: `packages/ui-web/src/feed.jsx` and
  `packages/ui-native/src/feed.jsx`.
