# Feature 20 · College Hub

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The College Hub is one page, `/college`, about the student's own college and campus. It has up
to four tabs: Clubs, Events, Gossip and People. It has no API of its own. It only collects things
from other features and shows each tab only when that feature is switched on. If the student has
not picked a campus yet, each tab asks them to pick one first.

## 2. Status and flag

**Status: Built but switched off.** The page needs `college_hub.v1` (`COLLEGE_HUB_ENABLED`,
default false). Each tab also needs its own flag (code defaults, all false):

| Tab    | Flag        | Feature            |
| ------ | ----------- | ------------------ |
| Clubs  | `clubs.v1`  | [19](19-clubs.md)  |
| Events | `events.v1` | [21](21-events.md) |
| Gossip | `gossip.v1` | [22](22-gossip.md) |
| People | `search.v1` | [24](24-search.md) |

I cannot see the production Admin flags; these are the code defaults only.

## 3. What the user sees

1. With the flag on, the header shows a college chip (`CollegeChip`). Tapping it opens `/college`.
2. The page title is the college and campus label, for example "FakeTech · North Campus". With
   only one campus it is the college name alone (`campusLabel`).
3. Tabs appear for each feature that is on. With none on: "Nothing is open at your college yet.
   Check back soon."
4. If they have no campus yet: "Pick your campus first, so this shows Events at your campus." and
   the campus picker (`CampusPicker`, [feature 07](07-campus.md)).
5. Clubs shows the club directory (or a simple list). Events shows upcoming events at their campus.
   Gossip shows their campus posts (or asks them to turn gossip on). People opens Search preset to
   their college.
6. With the flag off, opening `/college` shows "The College Hub is not available yet."

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (CollegeHubPage)
  participant C as GET /v1/config
  participant I as identity campus
  participant M as Other modules
  W->>C: flags (already loaded at app start)
  W->>W: visibleHubTabs(flags)
  W->>I: GET /v1/me/campus (useMyCampus)
  I-->>W: college, campus, needsCampus, label
  alt needsCampus
    W->>W: show CampusPicker
  else tab chosen
    W->>M: clubs directory / events list / gossip posts / search link
    M-->>W: data for that tab
  end
```

## 5. Full code flow

1. **Flags reach the web app** through `GET /v1/config` ([feature 36](36-app-config.md)). The hook
   `useFlags` (`packages/features-core/src/react.jsx`) reads them.
2. **Header chip:** `AppShell` (`apps/web/src/widgets/app-shell/AppShell.jsx`) renders
   `CollegeChip` (`apps/web/src/features/campus/CollegeChip.jsx`), a link to `/college`. The route
   is set in `apps/web/src/app/App.jsx`. Mobile has the same chip and the route
   `apps/mobile/src/routes/college.jsx`.
3. **Page:** `CollegeHubPage` (`apps/web/src/pages/college/CollegeHubPage.jsx`):
   - `flags['college_hub.v1'] !== true` → the "not available" empty state.
   - `visibleHubTabs(flags)` (`packages/features-core/src/college/index.js`) keeps the entries of
     `HUB_TABS` whose flag is on, in order: clubs, events, gossip, people.
   - `useMyCampus` → `getMyCampus` → `GET /v1/me/campus` → identity `getMyCampus`
     (`apps/api/src/modules/identity/application/campus.js`). This route is student-only, so an
     account that is not a verified student gets `STUDENT_VERIFICATION_REQUIRED`
     ([feature 05](05-student-status-and-graduation.md)).
   - On an error: "Could not load your college. Try again." with a retry button.
   - `needsCampus` true → the campus picker inside the tab panel.
4. **Tabs:**
   - Clubs: `ClubDirectory` (`apps/web/src/widgets/club-post/ClubDirectory.jsx`) when `clubs.v1`
     is on (`useClubsV1Enabled`), otherwise a list from `useCollegeClubs` (`GET /v1/clubs`).
   - Events: `useEventList({ myCampusOnly: true })` → `GET /v1/events`, shown with `EventCard`
     and `EventDetail`.
   - Gossip: `useGossipPosts({ campus: 'mine' })`. Without gossip consent it shows "Turn on … to
     read posts here." with a link.
   - People: a link to Search for their college only. Search itself has no campus filter (an owner
     decision noted in the code).

## 6. Data flow with fake examples

`GET /v1/me/campus`. The answer:

```json
{
  "cluster": { "id": "cl-noida…", "name": "Noida" },
  "college": { "id": "col-1…", "name": "FakeTech University", "shortName": "FakeTech" },
  "campus": { "id": "cam-1…", "name": "North Campus", "slug": "north" },
  "campuses": [{ "id": "cam-1…", "name": "North Campus", "slug": "north" }],
  "needsCampus": false,
  "label": "FakeTech · North Campus",
  "pendingRequest": null
}
```

## 7. Tables and Redis keys

The hub reads no table itself. Through its tabs it uses `identity.users`, `platform.campuses` and
`identity.campus_change_requests` (campus), `clubs.*`, `events.*` and `gossip.*`. See each feature.

## 8. External services

None directly.

## 9. Security checks and limits

- Every tab's data comes from its own feature's API, with that feature's checks.
- Campus data is student-only on the server.
- Tabs are hidden on the client, but the server also refuses calls when a flag is off.

## 10. What can go wrong

| Problem           | User sees                                               |
| ----------------- | ------------------------------------------------------- |
| Hub flag off      | "The College Hub is not available yet."                 |
| No tab flags on   | "Nothing is open at your college yet. Check back soon." |
| Campus not picked | The campus picker                                       |
| Campus call fails | "Could not load your college. Try again."               |
| No gossip consent | "Turn on … to read posts here."                         |

## 11. Tests that cover it

- `apps/api/test/modules/phase26/hub.integration.test.js` and `campus.integration.test.js`.
- `packages/features-core/test/college.test.js` and `apps/web/e2e/college-hub.spec.js`.

## 12. Summary

1. One page, `/college`, opened from the college chip in the header.
2. Off by default (`college_hub.v1`), and each tab has its own flag.
3. It reads the student's campus first and asks for one if missing.
4. Tabs reuse clubs, events, gossip and search.
5. It has no API of its own.
