# Vouch icon system

Part of the Burgundy & Paper spec (`DESIGN-SPEC.md`). Pictures: `reference/02-icon-system.png`
and `reference/03-icons-in-use.png`. Reference code: `vouch-icons.reference.jsx` (a standalone
sketch; fold its ideas into the existing `Icon` / `IconButton` in `@vouch/ui-web` and
`@vouch/ui-native` rather than adding a second icon component).

## Rules

1. **One library:** Lucide (`lucide-react` on web, `lucide-react-native` on mobile). Both are
   on 1.72.0 today; upgrade both to 1.94.0 only if a name below is missing.
2. **Outline only, 1.5 px at every size:** `strokeWidth={1.5}` with `absoluteStrokeWidth`
   (today: 1.8, not absolute). Round caps and joins (Lucide default). Never fill a glyph, not
   even for the active state.
3. **Four sizes only:** `xs` 16 (captions, badges, admin tables), `sm` 20 (buttons, inputs,
   list rows, chips, desktop sidebar), `md` 24 (tab bar, top bar), `lg` 28 (Like and Pass only).
   Replace today's 22 and 30.
4. **Colour = `currentColor`.** Default `textMuted`; `text` in the top bar and on primary icon
   buttons; `primaryText` for the active tab, Like, Send and links; `onPrimary` inside burgundy
   buttons; status colours only inside badges with a word; danger only on destructive actions
   with a word. Never colour icons by category.
5. **One meaning per icon.** Screens ask for a meaning (the keys below), not a drawing. The
   heart means Like and nothing else; Discover is `compass`. `flag` = report, `ban` = block,
   `badge-check` = verified (the shield is the Safety centre).
6. **Touch targets ≥ 44 × 44** even for a 20 px icon (Like/Pass 64, Undo 48). Icon-only buttons
   need `aria-label` (web) / `accessibilityLabel` (native) and a tooltip on desktop. Decorative
   icons are hidden from screen readers. Navigation icons always have a visible label.
7. **States for icon buttons:** default transparent; hover `surfaceMuted`; pressed
   `borderSubtle`; focus 2 px `focus` ring with 2 px offset; disabled icon in `border` colour.
   Primary round buttons: hover `primaryHover`, pressed `primaryPressed` and scale 0.96 (no
   scale under reduced motion).
8. **Active nav state:** a `primarySoft` pill (64 × 32 mobile; full-row fill on desktop) behind
   the icon, icon `primaryText`, label weight 600. No gold, no filled glyph.
9. **No emoji as icons** in UI chrome (headers, tabs, buttons, badges, empty states). The
   college chip "🎓 Your College → …" becomes the `graduation-cap` icon + text. Emoji typed by
   users in content are fine.

## Current code → new icon

| Today (`ui-web` exports)                   | Change to                                             | Why                                          |
| ------------------------------------------ | ----------------------------------------------------- | -------------------------------------------- |
| `Heart` for the Discover tab               | `Compass`                                             | Heart is Like only                           |
| `ShieldCheck` / `CircleCheck` for verified | `BadgeCheck`                                          | Shield is the Safety centre                  |
| `MoreHorizontal`                           | `EllipsisVertical`                                    | Matches the reference and Android convention |
| `Send`                                     | `SendHorizontal`                                      | Calmer, aligned with the composer            |
| `ArrowLeft` for back                       | `ChevronLeft`                                         | One back icon everywhere                     |
| `UserRound` (Profile tab)                  | `CircleUserRound`                                     | Matches the tab set's visual weight          |
| `Users`                                    | `UsersRound` (clubs) / `HeartHandshake` (Matches tab) | Distinct meanings                            |

## Meaning → Lucide map

### Navigation

| Meaning (key)   | lucide-react / lucide-react-native | Lucide name         |
| --------------- | ---------------------------------- | ------------------- |
| `discover`      | `Compass`                          | `compass`           |
| `feed`          | `Newspaper`                        | `newspaper`         |
| `matches`       | `HeartHandshake`                   | `heart-handshake`   |
| `chats`         | `MessageCircle`                    | `message-circle`    |
| `profile`       | `CircleUserRound`                  | `circle-user-round` |
| `radar`         | `Radar`                            | `radar`             |
| `gossip`        | `MessagesSquare`                   | `messages-square`   |
| `events`        | `CalendarDays`                     | `calendar-days`     |
| `search`        | `Search`                           | `search`            |
| `college`       | `Landmark`                         | `landmark`          |
| `clubs`         | `UsersRound`                       | `users-round`       |
| `notifications` | `Bell`                             | `bell`              |

### Core actions

| Meaning (key) | lucide-react / lucide-react-native | Lucide name          |
| ------------- | ---------------------------------- | -------------------- |
| `like`        | `Heart`                            | `heart`              |
| `pass`        | `X`                                | `x`                  |
| `close`       | `X`                                | `x`                  |
| `undo`        | `Undo2`                            | `undo-2`             |
| `send`        | `SendHorizontal`                   | `send-horizontal`    |
| `game`        | `Dices`                            | `dices`              |
| `addPhoto`    | `ImagePlus`                        | `image-plus`         |
| `camera`      | `Camera`                           | `camera`             |
| `edit`        | `Pencil`                           | `pencil`             |
| `delete`      | `Trash2`                           | `trash-2`            |
| `reorder`     | `GripVertical`                     | `grip-vertical`      |
| `save`        | `Bookmark`                         | `bookmark`           |
| `create`      | `Plus`                             | `plus`               |
| `back`        | `ChevronLeft`                      | `chevron-left`       |
| `next`        | `ChevronRight`                     | `chevron-right`      |
| `more`        | `EllipsisVertical`                 | `ellipsis-vertical`  |
| `filters`     | `SlidersHorizontal`                | `sliders-horizontal` |
| `settings`    | `Settings`                         | `settings`           |
| `logout`      | `LogOut`                           | `log-out`            |
| `joinClub`    | `UserPlus`                         | `user-plus`          |
| `hostEvent`   | `CalendarPlus`                     | `calendar-plus`      |
| `inviteCode`  | `Ticket`                           | `ticket`             |
| `download`    | `Download`                         | `download`           |
| `confirm`     | `Check`                            | `check`              |
| `read`        | `CheckCheck`                       | `check-check`        |

### Profile, privacy, safety and status

| Meaning (key)    | lucide-react / lucide-react-native | Lucide name      |
| ---------------- | ---------------------------------- | ---------------- |
| `verified`       | `BadgeCheck`                       | `badge-check`    |
| `pending`        | `Clock`                            | `clock`          |
| `rejected`       | `CircleX`                          | `circle-x`       |
| `info`           | `Info`                             | `info`           |
| `warning`        | `TriangleAlert`                    | `triangle-alert` |
| `safety`         | `ShieldCheck`                      | `shield-check`   |
| `private`        | `Lock`                             | `lock`           |
| `visible`        | `Eye`                              | `eye`            |
| `hide`           | `EyeOff`                           | `eye-off`        |
| `report`         | `Flag`                             | `flag`           |
| `block`          | `Ban`                              | `ban`            |
| `unmatch`        | `UserX`                            | `user-x`         |
| `trustedContact` | `Contact`                          | `contact`        |
| `quietHours`     | `Moon`                             | `moon`           |
| `course`         | `GraduationCap`                    | `graduation-cap` |
| `area`           | `MapPin`                           | `map-pin`        |
| `studentId`      | `IdCard`                           | `id-card`        |
| `prompts`        | `Sparkles`                         | `sparkles`       |

### Admin console

| Meaning (key)      | lucide-react / lucide-react-native | Lucide name      |
| ------------------ | ---------------------------------- | ---------------- |
| `priority`         | `Siren`                            | `siren`          |
| `reports`          | `Flag`                             | `flag`           |
| `photoReview`      | `ImageIcon`                        | `image`          |
| `idVerification`   | `IdCard`                           | `id-card`        |
| `bans`             | `Ban`                              | `ban`            |
| `restrictions`     | `Lock`                             | `lock`           |
| `rankingTests`     | `FlaskConical`                     | `flask-conical`  |
| `metrics`          | `ChartLine`                        | `chart-line`     |
| `fairness`         | `Scale`                            | `scale`          |
| `eventApprovals`   | `CalendarCheck`                    | `calendar-check` |
| `auditLog`         | `ScrollText`                       | `scroll-text`    |
| `featureFlags`     | `ToggleRight`                      | `toggle-right`   |
| `grievances`       | `Inbox`                            | `inbox`          |
| `userLookup`       | `UserSearch`                       | `user-search`    |
| `overdueDeletions` | `CalendarX`                        | `calendar-x`     |
| `lawfulRequests`   | `Landmark`                         | `landmark`       |
