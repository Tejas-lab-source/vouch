# Vouch design system

**Direction E — Modern Indian, trustworthy, fun.** This file is the source of truth for the
visual design. The boards in this folder (`vouch-ui-showcase.png.png`,
`vouch-design-board.png.png`, `vouch-design-system.png.png`) are visual references only; where
they disagree with this file (they show several palettes and type sizes), this file wins.

Every value below lives in code in one place, `packages/ui-tokens/src/index.js`, which feeds
the web CSS variables (`@vouch/ui-web/styles.css`), the native theme (`@vouch/ui-native`
`useTheme()`) and the landing page. To change the brand, change the tokens.

## Colours

| Role       | Light     | Dark      |
| ---------- | --------- | --------- |
| Primary    | `#D62828` | `#D62828` |
| Secondary  | `#F8D7DA` | `#3B1F1F` |
| Background | `#FFF7F0` | `#0B0B0F` |
| Surface    | `#FFFFFF` | `#1F1F24` |
| Text       | `#1F2937` | `#FFFFFF` |
| Muted text | `#6B7280` | `#9CA3AF` |
| Success    | `#16A34A` | `#16A34A` |
| Error      | `#DC2626` | `#DC2626` |

Dark mode uses this palette; it is not an inverted light mode.

### Accessibility adjustments (WCAG 2.2 AA)

The spec colours are kept for fills, icons and large shapes. A few spec colours are below 4.5:1
when used **as text** on some backgrounds, so the tokens add text-only variants, each the
smallest lightness change that passes. The original colour is still used everywhere it passes.

| Token (theme)            | Spec      | Used                  | Why                                                                                                                          |
| ------------------------ | --------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `primaryText` (dark)     | `#D62828` | `#E26666`             | Red text/outline on `#0B0B0F` is 3.92:1, on `#1F1F24` 3.28:1 (needs 4.5). Now 5.92 / 4.94 / 4.51 on pink                     |
| `dangerText` (dark)      | `#DC2626` | `#E66363`             | Error text on `#0B0B0F` is 4.07:1, on `#1F1F24` 3.40:1. Now 5.92 / 4.95                                                      |
| `dangerText` (light)     | `#DC2626` | `#CA2121`             | Error text on the pale red "Rejected" badge (`#FEE2E2`) is 4.1:1. Now 4.58 or more everywhere                                |
| `successText` (light)    | `#16A34A` | `#11813B`             | Green text on `#FFF7F0` is 3.11:1, on the pale green badge less. Now 4.52 or more                                            |
| `primaryPressed` (light) | —         | `#BE2424`             | The spec's "darker red pressed". Chosen so red text on the pink pressed background passes (4.53)                             |
| `border` (both)          | "subtle"  | `#8791A1` / `#696975` | Input outlines are the only edge of a field, so they need 3:1 (WCAG 1.4.11). Cards and dividers keep a subtle `borderSubtle` |

White text on Primary (5.01:1) and on Error (4.83:1) passes in both themes, so filled buttons
use the spec colours as they are. Muted text is never placed on the pink Secondary colour in
light mode (3.62:1).

### Supporting colours (derived, not in the spec)

| Token                         | Light                 | Dark                  | Use                            |
| ----------------------------- | --------------------- | --------------------- | ------------------------------ |
| `successSoft`                 | `#DCFCE7`             | `#0F2A1A`             | Verified badge background      |
| `warningSoft` / `warningText` | `#FEF3C7` / `#92400E` | `#3A2A0A` / `#FBBF24` | "Pending review" badge (amber) |
| `dangerSoft`                  | `#FEE2E2`             | `#3B1F1F`             | "Rejected" badge background    |
| `surfaceMuted`                | `#F6EDE6`             | `#2A2A30`             | Skeletons, photo placeholders  |
| `borderSubtle`                | `#EEDFD6`             | `#2E2E35`             | Card and list dividers         |
| `primaryDisabled`             | `#EBA9A9`             | `#5A2525`             | Muted red (disabled primary)   |

## Typography

| Style   | Font    | Size | Weight       | Line height |
| ------- | ------- | ---- | ------------ | ----------- |
| H1      | Poppins | 30   | Bold 700     | 38          |
| H2      | Poppins | 20   | SemiBold 600 | 28          |
| Body    | Inter   | 15   | Regular 400  | 22          |
| Caption | Inter   | 12   | Medium 500   | 16          |
| Label\* | Inter   | 15   | SemiBold 600 | 20          |

\* Label (buttons, list titles) is derived from Body; it is not in the spec.

Fonts are self-hosted: `@fontsource/poppins` and `@fontsource/inter` (web, WOFF2, only the
weights above, Latin subset) and `@expo-google-fonts/poppins` / `@expo-google-fonts/inter`
(mobile, bundled TTFs). No runtime request goes to Google.

## Spacing

`4, 8, 12, 16, 24, 32, 40, 48` (tokens `space[1]` … `space[8]`).

## Radius

| Element | Radius    |
| ------- | --------- |
| Cards   | 16        |
| Buttons | 24 (pill) |
| Inputs  | 16        |
| Chips   | 20        |
| Modals  | 24        |
| Avatars | round     |

## Shadows

| Element | Shadow                         |
| ------- | ------------------------------ |
| Cards   | `0 6px 16px rgba(0,0,0,0.10)`  |
| Buttons | `0 2px 8px rgba(0,0,0,0.08)`   |
| Modals  | `0 12px 32px rgba(0,0,0,0.16)` |
| Inputs  | none; a 1px border             |

## Buttons

| Variant   | Normal      | Pressed         | Disabled  |
| --------- | ----------- | --------------- | --------- |
| Primary   | red filled  | darker red      | muted red |
| Secondary | red outline | pink background | faded     |
| Ghost     | transparent | light pink      | muted     |
| Danger    | red filled  | dark red        | muted     |

All buttons are at least 44 px tall and show a visible focus ring.

## Components

- **Verified badge:** green tick (ShieldCheck / check) on pale green.
- **Pending review:** amber badge. **Rejected:** red badge.
- **Interest chips:** pale pink (Secondary), rounded (20).
- **Chat bubbles:** outgoing red with white text; incoming white (dark surface in dark mode).
- **Toasts:** rounded, with a success or error icon.
- **Bottom navigation:** Discover, Matches, Chats, Profile.

## Icons

Lucide, outline, stroke width 1.8 (`lucide-react` on the web, `lucide-react-native` on mobile).

| Meaning  | Icon          |
| -------- | ------------- |
| Like     | Heart         |
| Pass     | X             |
| Chat     | MessageCircle |
| Matches  | Users         |
| Profile  | UserRound     |
| Verified | ShieldCheck   |
| Report   | Flag          |
| Block    | Ban           |
| Settings | Settings      |
| Alerts   | Bell          |

## Mood

Indian-inspired patterns and college illustrations stay subtle, and never sit behind text
that must be read. The illustrations are placeholders (`packages/ui-web/assets/`,
`apps/mobile/assets/illustrations/`) until final art arrives: replace the SVG files, keep the
names.

## Radar (Phase 18)

Rings, not a map. The Radar screen draws three concentric rings labelled **Very close**, **Nearby** and
**Around** in `--color-border-subtle`, with a person as a dot in the primary red (#D62828) at the angle the server
gives, inside the ring of their band. A slow sweep animates behind the rings and is **removed** when the person
asks for reduced motion (`prefers-reduced-motion` on the web, the system setting on mobile). Dots are buttons of at
least 44 px with a full label ("name, age, band"); a **List view** shows the same people for screen readers and
anyone who prefers it. Copy never shows a number of metres or kilometres, a count of people, an arrow or a map.
Headings use Poppins, body text Inter. The Radar tab uses the shield icon; the card in the sheet is the normal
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

A text-only tab with the tab name from `GOSSIP_DISPLAY_NAME` (default "Gossip") and the cup icon (☕). The tab, the feed cards and the settings row appear only while `gossip.v1` is on.

- **Cards** carry a nickname, an age ("3h"), the text and the five reactions (😂 🔥 😮 ☕ 👀) with counts; there is no avatar, no author and no comment box. The card in the club feed has its own tint and the label "☕ Gossip" so it never looks like a club post.
- **Composer:** tappable nickname chips, a character counter, live hints that name the rule (never the word), and a "Checking your post…" state. Results say which rule to fix; self-harm and sexual-violence posts get a kind support screen with helplines from configuration.
- **Consent** is a one-time screen with the exact line "Anonymous to students. Not anonymous to Vouch. Threats and illegal content will be acted on and may be shared with authorities." and a DRAFT marker until a lawyer approves it.
- Targets are 44 px or more, reactions are real buttons with `aria-pressed` and counts in their names, and nothing relies on colour alone.

## Private / public profiles (Phase 20)

Direction E tokens only (no new colours). **Choice screen:** two full-width option cards (Public, Private), none
preselected, each with a one-line example ("What others see"); Private shows a lock and, when unavailable, the reason
and how to fix it under the cards. **Preview card:** the normal card with one cover photo, the name, age, college and
badge, and a muted note "🔒 N more photos and details unlock when you match" (no field names). **Settings → Privacy:**
the two options, a checklist of preview details, a cover picker that offers only eligible photos, and "See as others
see you", which renders the server's own preview. Radios and checkboxes have visible labels, 44 px targets and
`aria` state; the teaser is a `note` role. Strings are `privacy.*`, `card.locked.*` in `packages/i18n` (English and Hindi).

## People Search (Phase 21)

Direction E tokens only (no new colours). **Search tab:** a search field labelled "First name" (hint: at least 3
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

Direction E tokens only (no new colours). A **Games** button in the conversation composer opens a picker (nine games, a
Campus Edition tab for people at the same college, a "Flirty" level shown only when both people turned it on). Everything
else is a **game card** in the thread: invite (Accept / "Maybe later"), prompt (Skip, End game), reveal, ended (a neutral
"Game ended", never "you lost", "expired" or a score). A **game bar** under the header shows the open game with an
**End game** button. Every card has **Report**, which opens the chat report dialog. Choices are real radio or button
controls with `aria` state, 44 px targets and visible labels; focus moves to the new card; motion (card reveal, emoji
bounce) is off under `prefers-reduced-motion`. Settings has **Flirty games** and **Game suggestions** switches. Strings
are `games.*` in `packages/i18n` (English; Hindi in `hi-games.js`, flagged for native-speaker review).

## Events (Phase 23)

Direction E tokens only (no new colours). The **Events** tab (flag `events.v1`) lists upcoming events as cards (emoji and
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
