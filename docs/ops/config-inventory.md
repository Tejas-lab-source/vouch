# Config inventory (Phase 27, Stage 3)

Every env var declared in `packages/contracts/src/env.js` (the one schema the API, worker and crons
load), grouped by the module that reads it. Generated from the code on 2026-12-17; regenerate the
tables when env.js changes (the script is described at the end).

- **Read by**: where the var is read. `platform` is `apps/api/src` outside the modules (kernel,
  server, config route); `api` is `apps/api` scripts and entry points; `pkg:*` are shared packages;
  `recs-trainer` is the Python trainer; `scripts` is the repo `scripts/` folder.
- **render.yaml (prod services)**: the value on each production service that sets it (API, worker,
  crons, in file order). `(secret)` is `sync: false`, set in the Render dashboard; `(linked)` comes
  from the database or Key Value service. `—` means the schema default applies.
- **staging**: the `vouch-api-staging` service. **render.free.yaml / .env.example**: whether the
  free-plan blueprint and the local example set it.

## Unused vars

None remain. `apps/api/test/platform/env-usage.test.js` fails when a declared var is read nowhere
(apps, packages, scripts, the trainer; tests and e2e stacks do not count).

Removed in Phase 27 because no code read them:

| Var                                                         | Why it was dead                                                                                                                    | What to do instead                                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `BREVO_API_KEY` (and the `brevo` value of `EMAIL_PROVIDER`) | No Brevo adapter exists; `EMAIL_PROVIDER=brevo` already failed at start-up in identity.                                            | Use `resend` (or `console` locally).                                          |
| `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_OFFICER_EMAIL`         | Never read. The grievance page and privacy notice take the officer's name and email from `NOTICE_PLACEHOLDERS` in `packages/i18n`. | Owner item C1: fill in `NOTICE_PLACEHOLDERS` (with the lawyer) before launch. |
| `EVENTS_ADDRESS_SECRET`                                     | Marked "Not used: addresses are sealed with the platform PII key".                                                                 | Nothing; `PII_ENCRYPTION_KEY` seals addresses.                                |
| `METRICS_ENABLED`                                           | Never read; `/metrics` is always served on `METRICS_PORT`.                                                                         | Nothing.                                                                      |

None of them were set in `render.yaml` or `render.free.yaml`, so no Render change is needed. A
leftover value in a Render dashboard is ignored (the schema reads only the keys it declares).

## Flags

Feature flag env defaults (`*_ENABLED`) are listed here with everything else; their meaning,
production and staging values, owner and removal criteria are in [flags.md](flags.md).

## Inventory

### admin

| Var                       | Read by                                                   | render.yaml (prod services)          | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------- | --------------------------------------------------------- | ------------------------------------ | --------------------- | ---------------- | ------------ |
| `DEPLOY_ENV`              | admin, api, platform, web                                 | production / production / production | staging / staging     | yes              | —            |
| `EMAIL_HMAC_SECRET`       | admin, api, identity, scripts                             | (secret) / (secret)                  | (secret)              | yes              | yes          |
| `JWT_ACTIVE_KID`          | admin, api, identity, platform, scripts                   | (secret) / (secret)                  | (secret)              | yes              | yes          |
| `CORS_ORIGINS`            | admin, api, identity, platform, safety, web               | (secret) / (secret)                  | (secret)              | yes              | —            |
| `ADMIN_IP_ALLOWLIST`      | admin, pkg:contracts, platform                            | (secret) / (secret)                  | (secret)              | yes              | —            |
| `ADMIN_TOTP_KEY`          | admin, api, scripts                                       | (secret) / (secret)                  | (secret)              | yes              | —            |
| `ADMIN_TOKEN_TTL_MINUTES` | admin                                                     | —                                    | —                     | —                | yes          |
| `PII_ENCRYPTION_KEY`      | admin, clubs, events, identity, platform, safety, scripts | (secret) / (secret)                  | (secret)              | yes              | yes          |
| `PII_KEY_ID`              | admin, clubs, events, identity, safety, scripts           | —                                    | —                     | —                | yes          |
| `PII_RETIRED_KEYS`        | admin, clubs, events, identity, safety, scripts           | —                                    | —                     | —                | yes          |
| `LAWFUL_EXPORT_APPROVERS` | admin, pkg:contracts                                      | —                                    | —                     | —                | yes          |
| `LAWFUL_EXPORT_TTL_HOURS` | admin, pkg:contracts                                      | —                                    | —                     | —                | yes          |
| `SENTRY_DSN`              | admin, mobile, platform, web                              | (secret) / (secret)                  | (secret)              | —                | —            |

### api (entry points, scripts)

| Var                      | Read by                                       | render.yaml (prod services)          | render.yaml (staging)   | render.free.yaml | .env.example |
| ------------------------ | --------------------------------------------- | ------------------------------------ | ----------------------- | ---------------- | ------------ |
| `NODE_ENV`               | api, gossip, platform, radar, scripts, search | production / production / production | production / production | yes              | yes          |
| `ROLE`                   | api, platform                                 | serve / worker                       | all                     | yes              | yes          |
| `PRIVACY_NOTICE_VERSION` | api, identity, pkg:i18n, platform             | 2026-12-draft-4 / 2026-12-draft-4    | 2026-12-draft-4         | yes              | yes          |
| `DATABASE_URL`           | api, platform                                 | (linked) / (linked) / (linked)       | (linked) / (linked)     | yes              | yes          |
| `REDIS_URL`              | api, platform                                 | (linked) / (linked)                  | (linked)                | yes              | yes          |
| `JWT_SIGNING_KEYS`       | api, identity, platform, scripts              | (secret) / (secret)                  | (secret)                | yes              | yes          |
| `R2_ACCOUNT_ID`          | api, media                                    | (secret) / (secret) / (secret)       | (secret) / (secret)     | yes              | —            |
| `R2_ACCESS_KEY_ID`       | api, media                                    | (secret) / (secret) / (secret)       | (secret) / (secret)     | yes              | yes          |
| `R2_SECRET_ACCESS_KEY`   | api, media                                    | (secret) / (secret) / (secret)       | (secret) / (secret)     | yes              | yes          |
| `R2_BUCKET`              | api, media                                    | (secret) / (secret) / (secret)       | (secret) / (secret)     | yes              | yes          |
| `R2_ENDPOINT`            | api, media                                    | —                                    | —                       | yes              | yes          |
| `R2_REGION`              | api, media                                    | —                                    | —                       | yes              | yes          |
| `IMAGE_WEBP_QUALITY`     | api, media                                    | —                                    | —                       | —                | yes          |
| `IMAGE_MAX_PIXELS`       | api, media                                    | —                                    | —                       | —                | yes          |

### chat

| Var                                  | Read by        | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------------------ | -------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `RATE_LIMIT_MESSAGES_MINUTE`         | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_ENABLED`                 | chat, platform | false / false               | —                     | yes              | yes          |
| `CHAT_GAMES_NUDGES_ENABLED`          | chat, platform | false / false               | —                     | yes              | yes          |
| `CHAT_GAMES_INVITE_TTL_HOURS`        | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_INVITES_PER_DAY`         | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_IDLE_HOURS`              | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_INACTIVE_DAYS`           | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_NUDGES_PER_USER_PER_DAY` | chat           | —                           | —                     | —                | yes          |
| `CHAT_GAMES_ACTIONS_PER_MINUTE`      | chat           | —                           | —                     | —                | yes          |
| `CHAT_MAX_LINKS_PER_MESSAGE`         | chat           | —                           | —                     | —                | yes          |
| `CHAT_LINKS_AFTER_MESSAGES`          | chat           | —                           | —                     | —                | yes          |
| `CHAT_SCAN`                          | chat           | —                           | —                     | —                | yes          |

### clubs

| Var                         | Read by                                                          | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| --------------------------- | ---------------------------------------------------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `UPLOAD_MAX_BYTES`          | clubs, media, platform, safety                                   | —                           | —                     | —                | yes          |
| `LEGAL_RETENTION_DAYS`      | clubs, gossip, identity, pkg:api-client, pkg:contracts, pkg:i18n | —                           | —                     | —                | yes          |
| `EVENTS_FEED_PER_PAGE`      | clubs, events, pkg:contracts                                     | —                           | —                     | —                | yes          |
| `CLUB_MAX_POSTERS`          | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `CLUB_GRANT_MONTHS`         | clubs, pkg:api-client, pkg:contracts                             | —                           | —                     | —                | yes          |
| `CLUB_GRANT_REMINDER_DAYS`  | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `CLUB_PROOF_RETENTION_DAYS` | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `CLUB_POSTS_PER_DAY`        | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `CLUB_PREMOD_POSTS`         | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `CLUB_AUTOPUBLISH`          | clubs                                                            | —                           | —                     | —                | yes          |
| `CLUB_REQUESTS_PER_DAY`     | clubs                                                            | —                           | —                     | —                | yes          |
| `CLUB_GUIDELINES_VERSION`   | clubs, pkg:i18n                                                  | —                           | —                     | —                | yes          |
| `FEED_CACHE_SECONDS`        | clubs                                                            | —                           | —                     | —                | yes          |
| `FEED_MAX_PINS`             | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `FEED_SHORTENER_HOSTS`      | clubs, pkg:domain                                                | —                           | —                     | —                | yes          |
| `FEED_BLOCKED_TERMS`        | clubs, pkg:domain                                                | —                           | —                     | —                | yes          |
| `FEED_V2_ENABLED`           | clubs, platform                                                  | false / false               | —                     | yes              | yes          |
| `CLUBS_ENABLED`             | clubs, platform                                                  | false / false               | —                     | yes              | yes          |
| `GOSSIP_FEED_RATIO`         | clubs, pkg:contracts                                             | —                           | —                     | —                | yes          |
| `FEED_V2_CANDIDATES`        | clubs                                                            | —                           | —                     | —                | yes          |
| `CLUB_LIKES_PER_HOUR`       | clubs                                                            | —                           | —                     | —                | yes          |
| `CLUB_FOLLOW_BOOST`         | clubs                                                            | —                           | —                     | —                | —            |
| `CLUB_INVITE_DAYS`          | clubs, pkg:contracts                                             | —                           | —                     | —                | —            |
| `FEED_ENABLED`              | clubs, platform                                                  | false / false               | true                  | yes              | yes          |

### discovery

| Var                                      | Read by                              | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ---------------------------------------- | ------------------------------------ | --------------------------- | --------------------- | ---------------- | ------------ |
| `PHOTOS_MAX`                             | discovery, media, platform, profiles | —                           | —                     | —                | yes          |
| `DISCOVERY_WEIGHT_BASE`                  | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_WEIGHT_RECENCY`               | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_WEIGHT_COMPLETENESS`          | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_WEIGHT_NEW_USER`              | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_WEIGHT_INTENT`                | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_INTERESTS`             | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_LIFESTYLE`             | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_LANGUAGE`              | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_STYLE`                 | discovery                            | —                           | —                     | —                | —            |
| `RECS_CONGESTION_PENDING`                | discovery                            | —                           | —                     | —                | —            |
| `RECS_EXPLORATION_RATE`                  | discovery                            | —                           | —                     | —                | —            |
| `RECS_SELECTIVITY_THRESHOLD`             | discovery                            | —                           | —                     | —                | —            |
| `RECS_MIN_SWIPES`                        | discovery                            | —                           | —                     | —                | —            |
| `RECS_TASTE_SNAPSHOT_MINUTES`            | discovery                            | —                           | —                     | —                | —            |
| `RECS_TASTE_TTL_DAYS`                    | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_RELEVANCE`             | discovery                            | —                           | —                     | —                | —            |
| `RECS_R5_MIN_USERS`                      | discovery, recs-trainer              | 3000                        | —                     | —                | —            |
| `RECS_R5_MIN_SWIPES`                     | discovery, recs-trainer              | 200000                      | —                     | —                | —            |
| `RECS_R5_MIN_LIFT`                       | discovery, recs-trainer              | 0.05                        | —                     | —                | —            |
| `RECS_R5_MAX_MODEL_AGE_DAYS`             | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_WEIGHT_CF`                    | discovery                            | —                           | —                     | —                | —            |
| `DISCOVERY_RECENCY_HALF_LIFE_HOURS`      | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_NEW_USER_DAYS`                | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_EXPOSURE_CAP`                 | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_MAX_NEW_USERS_TOP10`          | discovery                            | —                           | —                     | —                | yes          |
| `DISCOVERY_CLUSTERS_ENABLED`             | discovery, platform, profiles        | false / false               | —                     | yes              | yes          |
| `DISCOVERY_REBUILD_DEBOUNCE_SECONDS`     | discovery                            | 30 / 30                     | —                     | yes              | yes          |
| `RECS_TRACKING_ENABLED`                  | discovery, platform                  | false / false               | true                  | yes              | yes          |
| `INTERACTIONS_RETENTION_DAYS`            | discovery, pkg:contracts             | —                           | —                     | —                | yes          |
| `INTERACTIONS_IMPRESSION_RETENTION_DAYS` | discovery, pkg:contracts             | —                           | —                     | —                | yes          |
| `INTERACTIONS_PARTITIONS_AHEAD`          | discovery                            | —                           | —                     | —                | yes          |
| `SIGNALS_BATCH_MAX`                      | discovery                            | —                           | —                     | —                | yes          |
| `SIGNALS_PER_MINUTE`                     | discovery                            | —                           | —                     | —                | yes          |

### events

| Var                              | Read by               | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| -------------------------------- | --------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `EVENTS_ENABLED`                 | events, platform      | false / false               | —                     | yes              | yes          |
| `EVENTS_PRIVATE_VENUES_ENABLED`  | events, platform      | false / false               | —                     | yes              | yes          |
| `EVENTS_TRIPS_ENABLED`           | events, platform      | false / false               | —                     | yes              | yes          |
| `EVENTS_ADDRESS_REVEAL_HOURS`    | events                | —                           | —                     | —                | yes          |
| `EVENTS_ADDRESS_AFTER_HOURS`     | events                | —                           | —                     | —                | yes          |
| `EVENTS_ADDRESS_PURGE_HOURS`     | events                | —                           | —                     | —                | yes          |
| `EVENTS_PROBATION_EVENTS`        | events                | —                           | —                     | —                | yes          |
| `EVENTS_MIN_ACCOUNT_AGE_DAYS`    | events                | —                           | —                     | —                | yes          |
| `EVENTS_GOOD_STANDING_DAYS`      | events                | —                           | —                     | —                | —            |
| `EVENTS_CREATE_PER_DAY`          | events                | —                           | —                     | —                | yes          |
| `EVENTS_JOIN_PER_DAY`            | events                | —                           | —                     | —                | yes          |
| `EVENTS_REPORTS_PER_DAY`         | events                | —                           | —                     | —                | —            |
| `EVENTS_ARCHIVE_DAYS`            | events                | —                           | —                     | —                | yes          |
| `EVENTS_DOCUMENT_RETENTION_DAYS` | events, pkg:contracts | —                           | —                     | —                | yes          |
| `EVENTS_RATING_DAYS`             | events                | —                           | —                     | —                | yes          |
| `EVENTS_REMINDER_HOURS`          | events                | —                           | —                     | —                | —            |
| `EVENTS_PAUSE_UPHELD_REPORTS`    | events                | —                           | —                     | —                | yes          |
| `EVENTS_PAUSE_WINDOW_DAYS`       | events                | —                           | —                     | —                | —            |
| `EVENTS_PAUSE_MIN_RATING`        | events                | —                           | —                     | —                | —            |
| `EVENTS_PAUSE_MIN_RATINGS`       | events                | —                           | —                     | —                | —            |
| `EVENTS_EMERGENCY_NUMBERS`       | events                | —                           | —                     | —                | yes          |

### gossip

| Var                                   | Read by                         | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------------------- | ------------------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `SUPPORT_EMAIL`                       | gossip, pkg:contracts, platform | (secret) / (secret)         | —                     | yes              | yes          |
| `GOSSIP_ENABLED`                      | gossip, platform                | false / false               | —                     | yes              | yes          |
| `TEXT_MODERATION_PROVIDER`            | gossip                          | openai / openai             | —                     | —                | yes          |
| `OPENAI_API_KEY`                      | gossip, scripts                 | (secret) / (secret)         | —                     | —                | —            |
| `OPENAI_MODERATION_MODEL`             | gossip, scripts                 | —                           | —                     | —                | yes          |
| `OPENAI_MODERATION_ENDPOINT`          | gossip                          | —                           | —                     | —                | —            |
| `OPENAI_MODERATION_TIMEOUT_MS`        | gossip, scripts                 | —                           | —                     | —                | yes          |
| `GOSSIP_MODERATION_DAILY_QUOTA`       | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_MODERATION_ATTEMPTS`          | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_MODERATION_BLOCK_SCORE`       | gossip, scripts                 | —                           | —                     | —                | yes          |
| `GOSSIP_MODERATION_HOLD_SCORE`        | gossip, scripts                 | —                           | —                     | —                | yes          |
| `GOSSIP_MODERATION_THRESHOLDS_JSON`   | gossip, scripts                 | —                           | —                     | —                | —            |
| `GOSSIP_MIN_ACCOUNT_AGE_DAYS`         | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_POSTS_PER_DAY`                | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_COOLDOWN_MINUTES`             | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_MIN_CHARS`                    | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_MAX_CHARS`                    | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_POST_TTL_HOURS`               | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_PURGE_DAYS`                   | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_BLOCKED_RETENTION_DAYS`       | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_FEED_DELAY_MINUTES`           | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_FEED_PER_PAGE`                | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_FEED_CACHE_SECONDS`           | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_AUTORESTRICT_BLOCKED`         | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_REPORTS_HIDE_WEIGHT`          | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_POST_PER_MINUTE`              | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_READ_PER_MINUTE`              | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_PRECHECK_PER_MINUTE`          | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_REACT_PER_MINUTE`             | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_REPORTS_PER_HOUR`             | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_NAMES_CACHE_SECONDS`          | gossip                          | —                           | —                     | —                | yes          |
| `GOSSIP_ROLL_REGEX`                   | gossip                          | —                           | —                     | —                | —            |
| `GOSSIP_SAFETY_HELP_URL`              | gossip                          | (secret) / (secret)         | —                     | —                | —            |
| `GOSSIP_SUPPORT_SELF_HARM_JSON`       | gossip                          | (secret) / (secret)         | —                     | —                | —            |
| `GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON` | gossip                          | (secret) / (secret)         | —                     | —                | —            |

### identity

| Var                               | Read by                    | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| --------------------------------- | -------------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `RATE_LIMIT_OTP_EMAIL_15M`        | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_OTP_EMAIL_DAY`        | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_OTP_IP_HOUR`          | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_OTP_DEVICE_HOUR`      | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_VERIFY_IP_15M`        | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_REFRESH_SESSION_HOUR` | identity                   | —                           | —                     | —                | yes          |
| `REFRESH_REUSE_GRACE_SECONDS`     | identity                   | —                           | —                     | —                | yes          |
| `ID_CARD_FALLBACK`                | identity, platform, safety | —                           | —                     | yes              | yes          |
| `EMAIL_PROVIDER`                  | identity, notifications    | resend / resend             | resend                | yes              | yes          |
| `EMAIL_FROM`                      | identity, notifications    | (secret) / (secret)         | (secret)              | yes              | yes          |
| `RESEND_API_KEY`                  | identity, notifications    | (secret) / (secret)         | (secret)              | yes              | yes          |
| `CAPTCHA_PROVIDER`                | identity, web              | turnstile / turnstile       | turnstile             | yes              | yes          |
| `TURNSTILE_SECRET_KEY`            | identity                   | (secret) / (secret)         | (secret)              | yes              | yes          |
| `WEB_APP_URL`                     | identity, safety           | (secret) / (secret)         | (secret)              | yes              | yes          |
| `SESSIONS_MAX`                    | identity                   | —                           | —                     | —                | yes          |
| `PHONE_HMAC_SECRET`               | identity, scripts          | (secret) / (secret)         | (secret)              | yes              | yes          |
| `LOGIN_ALERTS`                    | identity, notifications    | —                           | —                     | —                | yes          |
| `SECURITY_LINK_TTL_HOURS`         | identity                   | —                           | —                     | —                | yes          |
| `SMS_PROVIDER`                    | identity                   | msg91 / msg91               | msg91                 | yes              | yes          |
| `MSG91_AUTH_KEY`                  | identity                   | (secret) / (secret)         | (secret)              | —                | yes          |
| `MSG91_TEMPLATE_ID`               | identity                   | (secret) / (secret)         | (secret)              | —                | yes          |
| `DLT_ENTITY_ID`                   | identity                   | (secret) / (secret)         | (secret)              | —                | yes          |
| `SMS_SENDER_ID`                   | identity                   | (secret) / (secret)         | (secret)              | —                | yes          |
| `SMS_ENDPOINT`                    | identity                   | —                           | —                     | —                | —            |
| `SMS_DAILY_CAP`                   | identity                   | —                           | —                     | —                | yes          |
| `RATE_LIMIT_PHONE_OTP_HOUR`       | identity                   | —                           | —                     | —                | —            |
| `RATE_LIMIT_PHONE_OTP_DAY`        | identity                   | —                           | —                     | —                | —            |
| `GRADUATION_DATE`                 | identity                   | —                           | —                     | —                | yes          |
| `GRADUATION_REMINDER_DAYS`        | identity                   | —                           | —                     | —                | yes          |
| `SIGNUP_REQUIRE_GRAD_YEAR`        | identity                   | —                           | —                     | —                | —            |
| `APPEAL_TOKEN_TTL_MINUTES`        | identity                   | —                           | —                     | —                | yes          |
| `COLLEGE_HUB_ENABLED`             | identity, platform         | false / false               | —                     | yes              | yes          |

### media

| Var                                      | Read by         | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ---------------------------------------- | --------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `CDN_BASE_URL`                           | media           | (secret) / (secret)         | (secret)              | yes              | yes          |
| `IMAGE_WORKER_CONCURRENCY`               | media, platform | —                           | —                     | —                | yes          |
| `UPLOAD_URL_TTL_SECONDS`                 | media           | —                           | —                     | —                | yes          |
| `MEDIA_LIMIT_POST_IMAGE`                 | media           | —                           | —                     | —                | yes          |
| `MEDIA_LIMIT_CLUB_LOGO`                  | media           | —                           | —                     | —                | yes          |
| `MEDIA_LIMIT_CLUB_PROOF`                 | media           | —                           | —                     | —                | yes          |
| `PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS` | media           | —                           | —                     | —                | yes          |
| `CDN_PURGE_URL`                          | media           | —                           | —                     | —                | yes          |
| `CDN_PURGE_TOKEN`                        | media           | —                           | —                     | —                | yes          |

### notifications

| Var                          | Read by       | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ---------------------------- | ------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `PUSH_MESSAGE_BATCH_SECONDS` | notifications | —                           | —                     | —                | yes          |
| `ADMIN_ALERT_EMAIL`          | notifications | (secret) / (secret)         | (secret)              | yes              | —            |
| `PUSH_PROVIDER`              | notifications | expo / expo                 | expo                  | yes              | yes          |
| `EXPO_ACCESS_TOKEN`          | notifications | (secret) / (secret)         | (secret)              | —                | —            |

### pkg:contracts

| Var                   | Read by                 | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| --------------------- | ----------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `GOSSIP_DISPLAY_NAME` | pkg:contracts, platform | —                           | —                     | —                | yes          |

### platform

| Var                                | Read by  | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ---------------------------------- | -------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `HOST`                             | platform | —                           | —                     | —                | yes          |
| `PORT`                             | platform | —                           | —                     | —                | yes          |
| `LOG_LEVEL`                        | platform | info / info                 | info                  | yes              | yes          |
| `APP_MIN_SUPPORTED_VERSION`        | platform | —                           | —                     | —                | —            |
| `APP_LATEST_VERSION`               | platform | —                           | —                     | —                | —            |
| `METRICS_PORT`                     | platform | —                           | —                     | —                | yes          |
| `SHUTDOWN_DRAIN_MS`                | platform | —                           | —                     | —                | yes          |
| `DATABASE_REPLICA_URL`             | platform | —                           | —                     | —                | —            |
| `DATABASE_POOL_MAX`                | platform | —                           | —                     | —                | —            |
| `DATABASE_PREPARE`                 | platform | —                           | —                     | —                | —            |
| `TRUSTED_PROXIES`                  | platform | (secret) / (secret)         | (secret)              | yes              | yes          |
| `RATE_LIMIT_USER_MINUTE`           | platform | —                           | —                     | —                | yes          |
| `SOCKET_REFRESH_GRACE_SECONDS`     | platform | —                           | —                     | —                | yes          |
| `RATE_LIMIT_IP_MINUTE`             | platform | —                           | —                     | —                | yes          |
| `PRESSURE_MAX_EVENT_LOOP_DELAY_MS` | platform | —                           | —                     | —                | —            |
| `PRESSURE_MAX_HEAP_RATIO`          | platform | —                           | —                     | —                | —            |
| `PRESSURE_MAX_IN_FLIGHT`           | platform | —                           | —                     | —                | —            |
| `SESSION_REVOCATION_CACHE_SECONDS` | platform | —                           | —                     | —                | yes          |
| `QUIET_AFTER_MINUTES`              | platform | —                           | —                     | —                | yes          |
| `DISCOVERY_COLLEGE_FILTER_ENABLED` | platform | false / false               | —                     | yes              | yes          |
| `ONBOARDING_V2_ENABLED`            | platform | false / false               | —                     | yes              | yes          |
| `OTEL_EXPORTER_OTLP_ENDPOINT`      | platform | (secret) / (secret)         | (secret)              | —                | —            |

### profiles

| Var                                     | Read by            | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| --------------------------------------- | ------------------ | --------------------------- | --------------------- | ---------------- | ------------ |
| `PROFILE_PRIVACY_ENABLED`               | platform, profiles | false / false               | —                     | yes              | yes          |
| `PROFILE_PRIVACY_MOVE_BATCH`            | profiles           | —                           | —                     | —                | yes          |
| `PROFILE_PRIVACY_COVER_RECHECK_SECONDS` | profiles           | —                           | —                     | —                | yes          |
| `PROFILE_PRIVACY_PROMPT_SNOOZE_DAYS`    | profiles           | —                           | —                     | —                | yes          |
| `DISCOVERY_CLUSTER_MIN_ACTIVE`          | profiles           | 30 / 30                     | —                     | yes              | yes          |
| `DISCOVERY_CLUSTER_SWITCH_PER_DAY`      | platform, profiles | 10 / 10                     | —                     | yes              | yes          |

### radar

| Var                            | Read by              | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------------ | -------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `RADAR_ENABLED`                | platform, radar      | false / false               | —                     | yes              | yes          |
| `RADAR_SESSION_MINUTES`        | radar                | —                           | —                     | —                | yes          |
| `RADAR_SESSION_MAX_MINUTES`    | pkg:contracts, radar | —                           | —                     | —                | yes          |
| `RADAR_PING_MIN_SECONDS`       | radar                | —                           | —                     | —                | yes          |
| `RADAR_PRESENCE_TTL_SECONDS`   | radar                | —                           | —                     | —                | yes          |
| `RADAR_ACTIVE_NOW_SECONDS`     | radar                | —                           | —                     | —                | yes          |
| `RADAR_ON_MAX_HOURS`           | radar                | —                           | —                     | —                | yes          |
| `RADAR_MAX_ACCURACY_M`         | radar                | —                           | —                     | —                | yes          |
| `RADAR_CROWD_MIN`              | radar                | —                           | —                     | —                | yes          |
| `RADAR_ZONES_MAX`              | radar                | —                           | —                     | —                | yes          |
| `RADAR_NEARBY_PER_MINUTE`      | radar                | —                           | —                     | —                | yes          |
| `RADAR_WAVES_PER_HOUR`         | radar                | —                           | —                     | —                | yes          |
| `RADAR_WAVES_PER_DAY`          | radar                | —                           | —                     | —                | —            |
| `RADAR_MAX_CELLS_PER_HOUR`     | radar                | —                           | —                     | —                | yes          |
| `RADAR_MAX_CELLS_PER_DAY`      | radar                | —                           | —                     | —                | yes          |
| `RADAR_MAP_MIN_PEOPLE`         | radar                | —                           | —                     | —                | yes          |
| `RADAR_MAP_REFRESH_SECONDS`    | radar                | —                           | —                     | —                | yes          |
| `RADAR_OFFSET_M`               | radar                | —                           | —                     | —                | yes          |
| `RADAR_MAX_SPEED_MPS`          | radar                | —                           | —                     | —                | yes          |
| `RADAR_ANOMALY_RESTRICT_COUNT` | radar                | —                           | —                     | —                | yes          |
| `RADAR_ZONE_KEY_ID`            | radar                | —                           | —                     | —                | yes          |
| `RADAR_ZONE_SECRET`            | radar, scripts       | (secret) / (secret)         | —                     | —                | —            |
| `RADAR_ANGLE_SECRET`           | radar, scripts       | (secret) / (secret)         | —                     | —                | —            |

### recs-trainer

| Var                   | Read by      | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| --------------------- | ------------ | --------------------------- | --------------------- | ---------------- | ------------ |
| `RECS_R5_WINDOW_DAYS` | recs-trainer | 90                          | —                     | —                | —            |

### safety

| Var                             | Read by               | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------------- | --------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `REPORT_AUTOHIDE_REPORTERS`     | safety                | —                           | —                     | —                | yes          |
| `REPORT_AUTOHIDE_DAYS`          | safety                | —                           | —                     | —                | yes          |
| `REPORTS_PER_DAY`               | safety                | —                           | —                     | —                | yes          |
| `PHOTO_REJECTIONS_FOR_REVIEW`   | safety                | —                           | —                     | —                | yes          |
| `MODERATION_PROVIDER`           | safety                | rekognition / rekognition   | rekognition           | yes              | yes          |
| `MODERATION_API_KEY`            | safety                | (secret) / (secret)         | (secret)              | —                | —            |
| `MODERATION_AWS_ACCESS_KEY_ID`  | safety                | (secret) / (secret)         | (secret)              | —                | —            |
| `MODERATION_AWS_REGION`         | safety                | ap-south-1 / ap-south-1     | ap-south-1            | —                | yes          |
| `MODERATION_ENDPOINT`           | safety                | —                           | —                     | —                | —            |
| `MODERATION_REJECT_CONFIDENCE`  | safety                | —                           | —                     | —                | yes          |
| `MODERATION_REVIEW_CONFIDENCE`  | safety                | —                           | —                     | —                | yes          |
| `MODERATION_FACE_AGE_CHECK`     | safety                | —                           | —                     | —                | yes          |
| `MODERATION_MINOR_AGE`          | safety                | —                           | —                     | —                | yes          |
| `FACE_PROVIDER`                 | safety                | rekognition / rekognition   | rekognition           | yes              | yes          |
| `FACE_AWS_ACCESS_KEY_ID`        | safety                | (secret) / (secret)         | (secret)              | —                | yes          |
| `FACE_AWS_SECRET_ACCESS_KEY`    | safety                | (secret) / (secret)         | (secret)              | —                | yes          |
| `FACE_AWS_REGION`               | safety                | ap-south-1 / ap-south-1     | ap-south-1            | —                | yes          |
| `FACE_COLLECTION_ID`            | safety                | —                           | —                     | —                | yes          |
| `FACE_LIVENESS_CLIENT_ROLE_ARN` | safety                | (secret) / (secret)         | (secret)              | —                | yes          |
| `FACE_ENDPOINT`                 | safety                | —                           | —                     | —                | —            |
| `FACE_MATCH_SIMILARITY`         | safety                | —                           | —                     | —                | —            |
| `FACE_DUPLICATE_SIMILARITY`     | safety                | —                           | —                     | —                | —            |
| `LIVENESS_MIN_CONFIDENCE`       | safety                | —                           | —                     | —                | —            |
| `FACE_CHECK_ATTEMPTS_PER_DAY`   | pkg:contracts, safety | —                           | —                     | —                | yes          |
| `FACE_WEB_FALLBACK_TTL_MINUTES` | pkg:contracts, safety | —                           | —                     | —                | —            |
| `PENDING_FRAME_MAX_DAYS`        | safety                | —                           | —                     | —                | —            |
| `REPORT_INVESTIGATE_REPORTERS`  | safety                | —                           | —                     | —                | yes          |
| `REPORT_INVESTIGATE_DAYS`       | safety                | —                           | —                     | —                | yes          |
| `REPORTER_MIN_ACCOUNT_DAYS`     | safety                | —                           | —                     | —                | yes          |
| `REPORT_BURST_HOURS`            | safety                | —                           | —                     | —                | yes          |
| `REPORT_BURST_LINKED`           | safety                | —                           | —                     | —                | yes          |
| `PRIORITY_REVIEW_HOURS`         | safety                | —                           | —                     | —                | yes          |
| `PRIORITY_ALERT_HOURS`          | safety                | —                           | —                     | —                | yes          |
| `NCII_ACTION_HOURS`             | pkg:contracts, safety | —                           | —                     | —                | yes          |
| `NCII_ALERT_HOURS`              | safety                | —                           | —                     | —                | yes          |
| `TAKEDOWN_ORDER_HOURS`          | pkg:contracts, safety | —                           | —                     | —                | yes          |
| `URGENT_COMPLAINT_HOURS`        | pkg:contracts, safety | —                           | —                     | —                | yes          |
| `FALSE_REPORT_WARN_AFTER`       | safety                | —                           | —                     | —                | yes          |
| `FALSE_REPORT_LIMIT_AFTER`      | safety                | —                           | —                     | —                | yes          |
| `REQUEST_VERIFICATION_DAYS`     | safety                | —                           | —                     | —                | yes          |
| `GRIEVANCE_ACK_HOURS`           | safety                | —                           | —                     | —                | yes          |
| `GRIEVANCE_RESOLVE_DAYS`        | pkg:contracts, safety | —                           | —                     | —                | yes          |
| `RADAR_AUTORESTRICT_REPORTS`    | safety                | —                           | —                     | —                | yes          |
| `RADAR_AUTORESTRICT_DAYS`       | safety                | —                           | —                     | —                | yes          |
| `SEARCH_ANOMALY_RESTRICT_COUNT` | safety                | —                           | —                     | —                | yes          |

### scripts

| Var                    | Read by           | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ---------------------- | ----------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `COOKIE_SECRET`        | platform, scripts | (secret) / (secret)         | (secret)              | yes              | yes          |
| `SEARCH_RANK_SECRET`   | scripts, search   | (secret) / (secret)         | —                     | —                | yes          |
| `SEARCH_LOG_SECRET`    | scripts, search   | (secret) / (secret)         | —                     | —                | yes          |
| `METRICS_SCRAPE_TOKEN` | platform, scripts | (secret) / (secret)         | (secret)              | yes              | —            |

### search

| Var                            | Read by               | render.yaml (prod services) | render.yaml (staging) | render.free.yaml | .env.example |
| ------------------------------ | --------------------- | --------------------------- | --------------------- | ---------------- | ------------ |
| `SEARCH_ENABLED`               | platform, search      | false / false               | —                     | yes              | yes          |
| `SEARCH_CROSS_COLLEGE_ENABLED` | platform, search      | false / false               | —                     | yes              | yes          |
| `SEARCH_PER_DAY`               | search                | —                           | —                     | —                | yes          |
| `SEARCH_PER_MINUTE`            | search                | —                           | —                     | —                | yes          |
| `SEARCH_LIKES_PER_DAY`         | search                | —                           | —                     | —                | yes          |
| `SEARCH_LIKE_WEEKS_PER_TARGET` | search                | —                           | —                     | —                | yes          |
| `SEARCH_LOG_RETENTION_DAYS`    | pkg:contracts, search | —                           | —                     | —                | yes          |
| `SEARCH_ANOMALY_SAME_TARGET`   | search                | —                           | —                     | —                | yes          |
| `SEARCH_ANOMALY_BLOCKER_HITS`  | search                | —                           | —                     | —                | yes          |
| `SEARCH_ANOMALY_VARIANTS`      | search                | —                           | —                     | —                | yes          |
| `SEARCH_ANOMALY_LIMIT_HITS`    | search                | —                           | —                     | —                | yes          |

## Regenerating

The tables are produced by scanning env.js for keys (four-space indented `KEY:` lines), then
searching `apps/`, `packages/` and `scripts/` (JS and Python, excluding tests, e2e, `dist`,
`node_modules`) for each key as a whole word, and reading `render.yaml`, `render.free.yaml` and
`.env.example`. Re-run the same search after adding or removing a var; the env-usage test keeps the
"unused" column empty.
