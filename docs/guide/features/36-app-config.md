# Feature 36 · App config and feature flags

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

When the app starts, it asks the server one question: "what should I show?". The answer,
`GET /v1/config`, holds the **feature flags** worked out for this person, the supported app
versions, the privacy notice version, their college and limits (for example the maximum photo
size). When an admin changes a flag, every open app reloads it within moments.

## 2. Status and flag

**Status: Working.** It works signed out too. Every flag is listed in
`apps/api/src/platform/flag-registry.js`, and its code default comes from an environment variable
in `packages/contracts/src/env.js` (for example `GOSSIP_ENABLED`, default `false`). A stored flag
in `platform.feature_flags` overrides the default. I cannot see the production flags, so the guide
gives code defaults only.

## 3. What the user sees

The user does not see the config itself. They see its effects:

1. Tabs and buttons appear or stay hidden. For example, the Gossip tab shows only when `gossip.v1`
   is on for them.
2. A phone with a too-old build sees an "Update required" screen (`minSupportedVersion`).
3. When an admin switches a feature on, it appears in open apps without a restart.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as App
  participant A as API config route
  participant F as flags.js
  participant R as Redis
  participant P as Postgres
  participant W as Sockets
  U->>A: GET /v1/config (x-app-version, x-platform)
  A->>F: evaluateAll(subject)
  F->>R: read platform:flags (30 s cache)
  alt cache empty
    F->>P: read platform.feature_flags
    F->>R: store platform:flags
  end
  A->>P: read the college and cluster
  A-->>U: versions, flags, college, limits
  Note over W,U: An admin changes a flag
  W-->>U: config.changed
  U->>A: GET /v1/config again
```

## 5. Full code flow

1. **Client:** `useConfig` (`packages/features-core/src/react.jsx`) calls `getConfig` from
   `@vouch/api-client`. It is cached for 5 minutes (`staleTime`). `useFlags` returns just the
   flags. `Slot` shows registered items only when their flag is on.
2. **Route:** `apps/api/src/platform/config-route.js` → `configRoute` registers
   `GET /v1/config` with `contractRoute(getConfig, …)`.
3. **Who is asking:** if there is a user token (`audience` `vouch:user`), it loads the user with
   `identity.getUser`. The **subject** for flags is the user id, public id and college, plus the
   `x-app-version` and `x-platform` headers.
4. **Flags:** `evaluated(subject)` calls `flags.evaluateAll`
   (`apps/api/src/platform/flags.js`), then adds the flags that need special care:
   - `auth.face_signup.v1` comes from the combined face check, never from the raw flag
     ([feature 02](02-sign-up-face-check.md)).
   - `auth.id_card` is `ID_CARD_FALLBACK`, but `false` while face sign-up is available.
   - Many flags use `flags.isEnabledOr(key, subject, default)`: the stored flag if there is one,
     otherwise the env default (for example `radar.v1` with `RADAR_ENABLED`).
5. **One flag:** `evaluateFlag` is on only when the flag is `enabled` and **every** rule matches.
   Rule types (`FlagRule` in `packages/contracts/src/config/index.js`): `campus`, `cohort`,
   `percentage` (a stable bucket per user, so the same people stay in), `platform`,
   `minAppVersion`, `killSwitch` and `users` (a list of public ids).
6. **Cache:** stored flags are cached in Redis under `platform:flags` for 30 seconds
   (`FLAG_CACHE_TTL_S`). `flags.invalidate` deletes it after an admin edit.
7. **Rest of the answer:** `minSupportedVersion` and `latestVersion` (`APP_MIN_SUPPORTED_VERSION`
   and `APP_LATEST_VERSION`, default `0.0.0`), `privacyNoticeVersion`, `supportEmail`, the
   college (`collegeOf`, from `platform.colleges_v` and `platform.campus_clusters`), discovery
   facts (`clusterSwitchesPerDay`), `faceSignup.phoneRequired`, `gossipName`, `limits` (photos,
   upload size, message and bio length, ages) and `sectionTypes`. Signed out, it also lists the
   colleges for the sign-up picker (`colleges`).
8. **Live updates:** after `putFlag` ([feature 34](34-admin-console.md)) the server broadcasts
   `config.changed`. `packages/realtime/src/index.js` then calls
   `queryClient.invalidateQueries` for the config key, so `useConfig` fetches again.
9. **Update gate (mobile):** `apps/mobile/src/app/AppRoot.jsx` compares the build version with
   `minSupportedVersion` and shows the update screen when it is older.

## 6. Data flow with fake examples

Request: `GET /v1/config` with headers `x-app-version: 1.2.0` and `x-platform: android`.

Answer (shortened):

```json
{
  "minSupportedVersion": "1.1.0",
  "latestVersion": "1.2.0",
  "privacyNoticeVersion": "2026-12-draft-5",
  "supportEmail": "support@vouch.example",
  "flags": { "gossip.v1": false, "radar.v1": false, "club.feed": true, "auth.id_card": true },
  "college": { "id": "c-1…", "name": "Example Institute of Technology", "clusterId": "k-1…" },
  "discovery": { "homeClusterName": "North Campus Cluster", "clusterSwitchesPerDay": 10 },
  "faceSignup": { "phoneRequired": true },
  "gossipName": "Gossip",
  "limits": { "minPhotos": 2, "maxPhotos": 6, "maxUploadBytes": 10485760, "minAge": 18 },
  "sectionTypes": ["prompts", "interests"]
}
```

The values above are examples, not the production values.

## 7. Tables and Redis keys

`platform.feature_flags`, `platform.colleges_v` (a view), `platform.campus_clusters` and
`identity.users` (read). Redis: `platform:flags` (30 s).

## 8. External services

None.

## 9. Security checks and limits

- It is read-only and safe to call signed out. It never says how many people are in a cluster.
- Flags are decided on the server. The API also checks the flag itself on every feature route, so
  hiding a button is not the only protection.
- Face sign-up is never shown as available unless every condition passes.

## 10. What can go wrong

| Problem                                  | What happens                                            |
| ---------------------------------------- | ------------------------------------------------------- |
| Redis down                               | `load` logs a warning and reads the flags from Postgres |
| Old app build                            | "Update required" screen on mobile                      |
| A stored flag has rules that never match | The feature stays off for everyone                      |

## 11. Tests that cover it

- `apps/api/test/platform/flags.test.js` (rules and evaluation).
- `apps/api/test/modules/phase14/security.integration.test.js`,
  `apps/api/test/modules/phase30/signup.integration.test.js` and
  `apps/api/test/modules/phase25/feed-v2.integration.test.js` (config answers).
- `apps/admin/test/flag-toggle.test.jsx` (changing a flag).

## 12. Summary

1. `GET /v1/config` tells each app what to show, even signed out.
2. Flags are worked out per person from stored rules or the env default.
3. Stored flags are cached in Redis for 30 seconds and cleared on change.
4. A flag change broadcasts `config.changed`, and apps reload the config.
5. The mobile app blocks builds older than `minSupportedVersion`.
