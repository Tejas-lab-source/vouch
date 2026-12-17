# Runtime flags (Phase 27, Stage 3)

The single list of runtime flags is `apps/api/src/platform/flag-registry.js`. Every key the API
reads with `flags.isEnabledOr(key, subject, default)` must be listed there; the test
`apps/api/test/platform/flag-registry.test.js` fails otherwise. The admin Flags page lists every
registered flag, including ones never saved, with the default that applies right now.

## How a flag resolves

1. A **stored flag** (admin Flags page, `platform.feature_flags`) wins: `enabled` plus optional
   rules (`users` allowlist, percentage, college). Cached in Redis for 30 s (`platform:flags`).
2. With no stored flag, the **env var** below (read once at start-up).
3. With neither, the **code fallback** below.

So a stored flag is the runtime switch and kill switch for every flag; the env var only sets the
default for a fresh environment. To turn a flag off in an emergency, store it with `enabled: false`
(takes effect within 30 s, no redeploy). Deleting the stored row returns to the env default.

Phase 27 changes:

- `profile.privacy.v1` is now one switch like the others. The admin list used to hard-code it as
  `false` whatever `PROFILE_PRIVACY_ENABLED` said; it now shows the env default. Production is
  unchanged (off).
- `club.feed`'s code default is now `false`, matching production. Staging keeps it on with
  `FEED_ENABLED: 'true'` in `render.yaml`; local `.env.example` and the test/e2e stacks set it on.
- `discovery.clusters.v1`, `discovery.college_filter.v1`, `recs.tracking` and the four recs
  flags with code-only defaults now appear on the admin Flags page.

## Flags

"Owner" is who decides the switch (always the product owner, with the named reviewer) and which
module's code reads it. Production values are from `render.yaml` (API and worker services);
staging is `vouch-api-staging`. A stored flag in either environment overrides these.

| Flag                          | Env var                            | Code fallback                | Production | Staging   | Owner (decides / module)                   | Remove when                                                                                       |
| ----------------------------- | ---------------------------------- | ---------------------------- | ---------- | --------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `chat.games.v1`               | `CHAT_GAMES_ENABLED`               | off                          | off        | off       | Product owner / chat                       | Games on for all users for 30 days with no kill-switch use; then delete the flag and its env var. |
| `chat.games.nudges`           | `CHAT_GAMES_NUDGES_ENABLED`        | off                          | off        | off       | Product owner / chat                       | Same as `chat.games.v1`, after nudge rates are reviewed.                                          |
| `club.feed`                   | `FEED_ENABLED`                     | off (was on before Phase 27) | off        | **on**    | Product owner (D1) / clubs                 | Feed launched to every college and stable for 30 days.                                            |
| `clubs.v1`                    | `CLUBS_ENABLED`                    | off                          | off        | off       | Product owner / clubs                      | College Clubs launched everywhere; legacy flag-off club views then deleted.                       |
| `college_hub.v1`              | `COLLEGE_HUB_ENABLED`              | off                          | off        | off       | Product owner / identity (hub)             | Hub launched everywhere and the nav chip is the only entry.                                       |
| `discovery.clusters.v1`       | `DISCOVERY_CLUSTERS_ENABLED`       | off                          | off        | off       | Product owner / discovery                  | Cluster discovery launched and the single-college path removed.                                   |
| `discovery.college_filter.v1` | `DISCOVERY_COLLEGE_FILTER_ENABLED` | off                          | off        | off       | Product owner / discovery (client setting) | Filter UI launched; then the setting is always shown.                                             |
| `events.v1`                   | `EVENTS_ENABLED`                   | off                          | off        | off       | Product owner + lawyer / events            | Events launched with safety review done.                                                          |
| `events.private_venues`       | `EVENTS_PRIVATE_VENUES_ENABLED`    | off                          | off        | off       | Product owner + lawyer / events            | Kept as a kill switch while private venues exist (high risk); do not remove.                      |
| `events.trips`                | `EVENTS_TRIPS_ENABLED`             | off                          | off        | off       | Product owner + lawyer / events            | Kept as a kill switch while trips exist (high risk); do not remove.                               |
| `feed.v2`                     | `FEED_V2_ENABLED`                  | off                          | off        | off       | Product owner / clubs                      | Feed v2 on for all for 30 days; then delete the v1 path.                                          |
| `gossip.v1`                   | `GOSSIP_ENABLED`                   | off                          | off        | off       | Product owner + lawyer / gossip            | Kept as a kill switch (user-generated anonymous content); do not remove.                          |
| `onboarding.v2`               | `ONBOARDING_V2_ENABLED`            | off                          | off        | off       | Product owner / profiles (client)          | v2 onboarding on for all; then delete the v1 screens.                                             |
| `profile.privacy.v1`          | `PROFILE_PRIVACY_ENABLED`          | off                          | off        | off       | Product owner / profiles                   | Privacy choice launched to all; enforcement is not gated, only the setting UI.                    |
| `radar.v1`                    | `RADAR_ENABLED`                    | off                          | off        | off       | Product owner + lawyer / radar             | Kept as a kill switch (location feature); do not remove.                                          |
| `recs.tracking`               | `RECS_TRACKING_ENABLED`            | **on** (D5)                  | off        | **on**    | Product owner (D5) / discovery             | Consent and notice cover tracking in production; then on everywhere and removable.                |
| `recs.ranking.v1`             | —                                  | on                           | on (code)  | on (code) | Product owner / discovery                  | Ranking stable; the unranked path deleted. Kill switch until then.                                |
| `recs.learning`               | —                                  | off                          | off        | off       | Product owner / discovery                  | Learning on for all after the fairness report is reviewed.                                        |
| `recs.cf`                     | —                                  | off                          | off        | off       | Product owner / discovery                  | Trainer runs in production and CF is on for all.                                                  |
| `recs.experiments`            | —                                  | on                           | on (code)  | on (code) | Product owner / discovery                  | Never removed: it is the switch that pauses all A/B experiments.                                  |
| `search.v1`                   | `SEARCH_ENABLED`                   | off                          | off        | off       | Product owner / search                     | Search launched to all.                                                                           |
| `search.cross_college`        | `SEARCH_CROSS_COLLEGE_ENABLED`     | off                          | off        | off       | Product owner / search                     | Cross-college search launched; keep while it is a privacy-sensitive widening.                     |

Not a flag: `auth.id_card` in `GET /v1/config` is `ID_CARD_FALLBACK` (config only, no stored row).

## Adding a flag

1. Read it with `flags.isEnabledOr('<key>', subject, config.<ENV> ?? false)`.
2. Add it to `FLAG_REGISTRY` (key, env var, fallback) and, if it has one, the env var to
   `packages/contracts/src/env.js`, `.env.example` and both render blueprints (off in production).
3. Add a row to the table above with its removal criteria.
