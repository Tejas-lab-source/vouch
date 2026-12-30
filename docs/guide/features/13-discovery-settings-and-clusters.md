# Feature 13 · Discovery settings and clusters

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Members choose **whom they see** (the college filter: only my college, or all colleges) and **who
sees them** (college visibility: only my college, or all). Colleges in the same city form a
**cluster**, for example "Noida". A member can "visit" another cluster to see people there. Face
accounts can also choose "only show verified students". Every change gives the settings a new
version number, so an old deck is never shown.

## 2. Status and flag

**Status: Working**, but some parts are switched off by default (code defaults from
`apps/api/src/platform/flag-registry.js`):

| Flag                          | Default                                  | Controls                                                                             |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `discovery.clusters.v1`       | off (`DISCOVERY_CLUSTERS_ENABLED`)       | Visiting other clusters. Off means you only see your home cluster.                   |
| `discovery.college_filter.v1` | off (`DISCOVERY_COLLEGE_FILTER_ENABLED`) | Showing the college filter control in the app (sent to clients by `GET /v1/config`). |

The college **visibility** rule always applies on the server. I cannot see the production Admin
flags; these are the code defaults only.

## 3. What the user sees

1. At the top of Discover (`DiscoverHeader`) they see their cluster and filter.
2. They pick "My college" or "All colleges" for whom they see.
3. In Settings they pick who can see them. Choosing "my college only" also locks their own filter
   to "my college", and brings them home if they were visiting.
4. With clusters on, they can pick another city. A cluster with few active people says "Few people
   here yet" and cannot be chosen.
5. If their chosen cluster disappears, they are moved home and see a notice (`cluster_reset`).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (DiscoverHeader)
  participant A as API profiles
  participant P as Postgres
  participant O as Worker
  participant D as discovery
  participant R as Redis
  W->>A: PUT /v1/me/discovery-settings {clusterId}
  A->>A: checks (flag, lock, active, selectable, 10 switches a day)
  A->>P: setDiscoverySettings (version + 1)
  A->>P: outbox discovery.settings_changed.v1 + profile.updated.v1
  A-->>W: new settings view
  O->>D: onSettingsChanged
  D->>R: drop the deck and refuse older builds
  D->>D: queue a build (settings_changed)
```

## 5. Full code flow

1. **Clusters list:** `GET /v1/discovery/clusters` → `profiles.listDiscoveryClusters`
   (`apps/api/src/modules/profiles/application/discovery-settings.js` → `makeDiscoverySettings`).
   `clustersFor` reads all clusters and their active counts. A cluster with fewer than `minActive`
   (30) active profiles is `lowActivity`. With the flag off, only home is returned. Otherwise the
   list is home first, then by name, each with `selectable`.
2. **Read settings:** `GET /v1/me/discovery-settings` → `profiles.getDiscoverySettings`. If the
   chosen cluster no longer exists, `save` moves the member home and sets the notice
   `cluster_reset`. `viewOf` → `effectiveSettings` works out the real values:
   - visibility `my_college` locks the filter to `my_college`
   - visiting another cluster forces the filter to `all_colleges`
     It returns `filterLocked`, `filterAvailable`, `clusterSwitchAllowed`, `version`,
     `verifiedStudentsOnly` and `faceNoticeDue`.
3. **Change settings:** `PUT /v1/me/discovery-settings` → `profiles.putDiscoverySettings`:
   - An account that is not a verified student cannot choose `my_college`
     (`STUDENT_VERIFICATION_REQUIRED`). A college that is only claimed never counts as your own.
   - Visibility `my_college` → the filter becomes `my_college`, and a visit ends.
   - A cluster change needs the flag on (`FEATURE_DISABLED`), no lock (`DISCOVERY_FILTER_LOCKED`),
     an active profile (`PROFILE_INCOMPLETE`) and a selectable cluster
     (`DISCOVERY_CLUSTER_UNAVAILABLE`). Rate limit `discovery:cluster-switch:{userId}`
     (`switchPerDay`, 10 a day).
   - The filter `my_college` while visiting → `COLLEGE_FILTER_NOT_AVAILABLE`.
   - `save` → `stores.profiles.setDiscoverySettings` (a new version) and emits
     `profile.updated.v1` and **`discovery.settings_changed.v1`**.
   - "Only show verified students" and "face notice seen" are saved with `setStudentSettings`,
     which also raises the version.
4. **Listener:** discovery `onSettingsChanged`
   (`apps/api/src/modules/discovery/application/consumers.js`) → `decks.invalidate(userId,
version)` drops the deck and sets the minimum version (`discovery:minver:{uid}`), then
   `enqueueBuild(userId, 'settings_changed')`.
5. **Where the rules apply:** the candidate query
   (`apps/api/src/modules/discovery/adapters/pg/candidate-source.js`) and the filter step
   `sameCollege` (`apps/api/src/modules/discovery/application/filters/same-college.js` →
   `collegeAllowed` in `apps/api/src/modules/discovery/domain/college.js`). The candidate's own
   visibility can never be bypassed by the viewer's settings. A stale deck is refused when it is
   written and when it is read ([feature 12](12-discovery-and-recommendations.md)).
6. **Clusters follow colleges:** the job `profiles.collegeClusters` (every 10 minutes) calls
   `discovery.syncCollegeClusters`, so students move with their college when staff assign it to a
   new cluster.
7. **Older clients:** `PATCH /v1/me/profile` with `onlyMyCollege` still works and is translated
   into these settings ([feature 09](09-profiles.md)).

## 6. Data flow with fake examples

`PUT /v1/me/discovery-settings` with `{ "collegeFilter": "all_colleges", "clusterId": "cl-delhi…" }`.

The answer (shortened):

```json
{
  "homeCluster": { "id": "cl-noida…", "name": "Noida", "isHome": true },
  "discoveryCluster": { "id": "cl-delhi…", "name": "Delhi", "isHome": false },
  "collegeFilter": "all_colleges",
  "collegeVisibility": "all_colleges",
  "filterLocked": false,
  "filterAvailable": false,
  "clusterSwitchAllowed": true,
  "version": 7
}
```

## 7. Tables and Redis keys

`profiles.profiles` (`college_filter`, `college_visibility`, `discovery_cluster_id`,
`discovery_settings_version`, `verified_students_only`, `face_notice_seen_at`, `only_my_college`),
`platform.campus_clusters` and `platform.outbox`. Redis: `discovery:deck:*`, `discovery:minver:*`
and `platform:rl:discovery:cluster-switch:*`.

## 8. External services

None.

## 9. Security checks and limits

- The visibility rule is enforced in the query and again in a filter step.
- Only verified students can limit to "my college".
- Cluster switches are rate limited, and the limit is not shown to the user.
- The version check makes sure an old deck is never served.

## 10. What can go wrong

| Problem                     | Code                            | User sees               |
| --------------------------- | ------------------------------- | ----------------------- |
| Filter locked by visibility | `DISCOVERY_FILTER_LOCKED`       | The control is disabled |
| Low-activity cluster        | `DISCOVERY_CLUSTER_UNAVAILABLE` | "Few people here yet"   |
| My college while visiting   | `COLLEGE_FILTER_NOT_AVAILABLE`  | The option is disabled  |
| Too many switches           | `RATE_LIMITED`                  | "Try again later"       |
| Not a verified student      | `STUDENT_VERIFICATION_REQUIRED` | The upload-ID prompt    |

## 11. Tests that cover it

- `apps/api/test/modules/phase24/discovery.integration.test.js`, `rules.test.js` and the other files in
  `apps/api/test/modules/phase24/`.
- `apps/api/test/modules/discovery/deck.integration.test.js` (stale decks).

## 12. Summary

1. Two settings: whom I see (filter) and who sees me (visibility).
2. Visibility `my_college` locks the filter. Visiting another cluster forces "all colleges".
3. Every change raises a version and emits `discovery.settings_changed.v1`.
4. Discovery drops the old deck and builds a new one.
5. Visiting clusters is off by default (`discovery.clusters.v1`).
