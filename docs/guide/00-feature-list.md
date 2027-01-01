# 00 · The full feature list (the checklist)

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This file lists **every feature** in Vouch. The rest of the guide uses it as a checklist:
each row links to the guide page that explains that feature in depth.

How this list was made. It was built from the code, not from old docs:

- **API routes.** All 321 HTTP endpoints were loaded from `packages/contracts/src/http/index.js`.
  Every endpoint is assigned to exactly one feature in the appendix at the end of this file.
- **Events.** All 62 domain events were taken from `packages/contracts/src/events/*.js`.
- **Jobs.** Every background job and timed (cron) job was taken from each module's manifest,
  `apps/api/src/modules/<module>/manifest.js`.
- **Flags.** All 23 runtime flags were taken from `apps/api/src/platform/flag-registry.js`
  (`FLAG_REGISTRY`), with their env defaults from `packages/contracts/src/env.js`.
- **Admin panels.** All 42 panels were loaded by calling each manifest's `admin.panels()`.
- **Screens.** Pages and screens were listed from `apps/web/src/app/App.jsx`,
  `apps/web/src/app/features.js`, `apps/mobile/src/routes/` and `apps/admin/src/features/`.
- **Socket messages.** Both lists in `packages/contracts/src/socket/index.js` were read:
  `CLIENT_EVENTS` and `SERVER_EVENTS`.

## How to read the "Status" column

| Status                     | Meaning                                                                                                                                                                                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Working**                | The code is finished and is on by default.                                                                                                                                                                                                                                                      |
| **Built but switched off** | The code is finished, but a flag decides whether users see it, and the flag is **off by default in the code**. The owner can switch it on in Admin → Feature flags. This guide cannot see the production Admin flags, so it always gives the **code default**. The live value may be different. |
| **Partly built**           | Some pieces exist but the feature is not finished. For example, the server is done but a screen is missing, or a paid provider is not connected yet.                                                                                                                                            |

> **What is a flag?** A flag is an on/off switch that is stored in the database table
> `platform.feature_flags`. The code checks it before it runs a feature. Real-life example: a
> light switch next to a door. The wiring (the code) is already in the wall. The switch
> (the flag) decides whether the light (the feature) is on.
>
> A flag is resolved in this order. First, a row saved in Admin. Second, the env variable
> named in `FLAG_REGISTRY`. Third, the fallback written in the code. See
> `apps/api/src/platform/flag-registry.js` → `flagDefaults`.

## A. Features that users see

| #   | Feature                                                                                | Status (code default)                                  | Flag (env default)                                                                                                      | Guide page                                                                                       |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Sign-up with college email (email one-time code)                                       | Working                                                | none                                                                                                                    | [features/01-sign-up-college-email.md](features/01-sign-up-college-email.md)                     |
| 2   | Sign-up with phone and a face check ("Path 2")                                         | Built but switched off                                 | `auth.face_signup.v1` (`FACE_SIGNUP_ENABLED`, false) plus `FACE_PROVIDER`/`SMS_PROVIDER`                                | [features/02-sign-up-face-check.md](features/02-sign-up-face-check.md)                           |
| 3   | Student ID card check (upgrade to "student verified")                                  | Working (needs a moderator to review)                  | none                                                                                                                    | [features/03-id-card-verification.md](features/03-id-card-verification.md)                       |
| 4   | Sign-in, sessions, devices, "this wasn't me", add a phone number                       | Working                                                | none                                                                                                                    | [features/04-sign-in-and-sessions.md](features/04-sign-in-and-sessions.md)                       |
| 5   | Student status, graduation year and re-verification                                    | Working                                                | none                                                                                                                    | [features/05-student-status-and-graduation.md](features/05-student-status-and-graduation.md)     |
| 6   | Privacy notice and consents (notice, face data, gossip, radar)                         | Working                                                | none                                                                                                                    | [features/06-consents-and-privacy-notice.md](features/06-consents-and-privacy-notice.md)         |
| 7   | Campus: pick a campus and ask to change it                                             | Built but switched off                                 | `college_hub.v1` (`COLLEGE_HUB_ENABLED`, false)                                                                         | [features/07-campus.md](features/07-campus.md)                                                   |
| 8   | Onboarding (first-time profile set-up)                                                 | Working (v1); v2 built but switched off                | `onboarding.v2` (`ONBOARDING_V2_ENABLED`, false)                                                                        | [features/08-onboarding.md](features/08-onboarding.md)                                           |
| 9   | Profiles: edit, sections, prompts, catalogs, preview                                   | Working                                                | none                                                                                                                    | [features/09-profiles.md](features/09-profiles.md)                                               |
| 10  | Photos: upload, order, delete, moderation                                              | Working                                                | `MODERATION_PROVIDER` env (`dev`, `manual` or `rekognition`)                                                            | [features/10-photos-and-moderation.md](features/10-photos-and-moderation.md)                     |
| 11  | Profile privacy (who sees my photos and details)                                       | Built but switched off                                 | `profile.privacy.v1` (`PROFILE_PRIVACY_ENABLED`, false)                                                                 | [features/11-profile-privacy.md](features/11-profile-privacy.md)                                 |
| 12  | Discovery deck and recommendations (ranking, learning, tests)                          | Working; learning and CF off                           | `recs.ranking.v1` (true), `recs.tracking` (true), `recs.experiments` (true), `recs.learning` (false), `recs.cf` (false) | [features/12-discovery-and-recommendations.md](features/12-discovery-and-recommendations.md)     |
| 13  | Discovery settings, college filter and clusters                                        | Settings working; filter and clusters switched off     | `discovery.college_filter.v1` (false), `discovery.clusters.v1` (false)                                                  | [features/13-discovery-settings-and-clusters.md](features/13-discovery-settings-and-clusters.md) |
| 14  | Swipes and "likes you" count                                                           | Working                                                | none                                                                                                                    | [features/14-swipes-and-likes.md](features/14-swipes-and-likes.md)                               |
| 15  | Matches, the match moment, and unmatch                                                 | Working                                                | none                                                                                                                    | [features/15-matches.md](features/15-matches.md)                                                 |
| 16  | Chat (real-time messages, receipts, settings, export)                                  | Working                                                | none                                                                                                                    | [features/16-chat.md](features/16-chat.md)                                                       |
| 17  | Chat games                                                                             | Built but switched off                                 | `chat.games.v1` (false), `chat.games.nudges` (false)                                                                    | [features/17-chat-games.md](features/17-chat-games.md)                                           |
| 18  | Club feed (v1 and v2: likes, saves, "interested", highlights)                          | Built but switched off                                 | `club.feed` (`FEED_ENABLED`, false), `feed.v2` (false)                                                                  | [features/18-club-feed.md](features/18-club-feed.md)                                             |
| 19  | Clubs: directory, follow, mute, club page, access, posting, members, invites, handover | Built but switched off                                 | `clubs.v1` (`CLUBS_ENABLED`, false); posting also uses `club.feed`                                                      | [features/19-clubs.md](features/19-clubs.md)                                                     |
| 20  | College Hub                                                                            | Built but switched off                                 | `college_hub.v1` (false)                                                                                                | [features/20-college-hub.md](features/20-college-hub.md)                                         |
| 21  | Events (create, join, attendance, ratings, hosts, private venues, trips)               | Built but switched off                                 | `events.v1` (false), `events.private_venues` (false), `events.trips` (false)                                            | [features/21-events.md](features/21-events.md)                                                   |
| 22  | Gossip (anonymous college posts)                                                       | Built but switched off                                 | `gossip.v1` (false)                                                                                                     | [features/22-gossip.md](features/22-gossip.md)                                                   |
| 23  | Radar (people nearby, campus map, waves, radar likes)                                  | Built but switched off                                 | `radar.v1` (`RADAR_ENABLED`, false)                                                                                     | [features/23-radar.md](features/23-radar.md)                                                     |
| 24  | People search                                                                          | Built but switched off                                 | `search.v1` (false), `search.cross_college` (false)                                                                     | [features/24-search.md](features/24-search.md)                                                   |
| 25  | Notifications (push, email, in-app badges, preferences, devices, digest)               | Working (push only goes out when `PUSH_PROVIDER=expo`) | none (providers by env)                                                                                                 | [features/25-notifications.md](features/25-notifications.md)                                     |
| 26  | Blocks                                                                                 | Working                                                | none                                                                                                                    | [features/26-blocks.md](features/26-blocks.md)                                                   |
| 27  | Reports and warnings                                                                   | Working                                                | none                                                                                                                    | [features/27-reports-and-warnings.md](features/27-reports-and-warnings.md)                       |
| 28  | Bans, feature restrictions and appeals                                                 | Working                                                | none                                                                                                                    | [features/28-bans-restrictions-appeals.md](features/28-bans-restrictions-appeals.md)             |
| 29  | Account deletion, data export and data retention                                       | Working                                                | none                                                                                                                    | [features/29-account-deletion-and-export.md](features/29-account-deletion-and-export.md)         |
| 30  | Grievances and lawful requests                                                         | Working                                                | none                                                                                                                    | [features/30-grievances-and-lawful-requests.md](features/30-grievances-and-lawful-requests.md)   |
| 31  | Safety help page, card safety tips and safety notices                                  | Working                                                | none                                                                                                                    | [features/31-safety-help-and-notices.md](features/31-safety-help-and-notices.md)                 |
| 32  | Appearance (theme) and language                                                        | Working (theme); Partly built (language)               | none                                                                                                                    | [features/32-appearance-and-language.md](features/32-appearance-and-language.md)                 |
| 33  | Landing page                                                                           | Working                                                | none                                                                                                                    | [features/33-landing-page.md](features/33-landing-page.md)                                       |

## B. Staff and platform features

| #   | Feature                                                                          | Status (code default) | Flag | Guide page                                                                           |
| --- | -------------------------------------------------------------------------------- | --------------------- | ---- | ------------------------------------------------------------------------------------ |
| 34  | Admin console: login, panels engine, feature flags, audit log, user lookup       | Working               | none | [features/34-admin-console.md](features/34-admin-console.md)                         |
| 35  | Admin verification queues (face checks, ID reviews, face templates, face status) | Working               | none | [features/35-admin-verification-queues.md](features/35-admin-verification-queues.md) |
| 36  | App config, version check and live config changes                                | Working               | none | [features/36-app-config.md](features/36-app-config.md)                               |
| 37  | Background jobs, schedules and the outbox                                        | Working               | none | [features/37-background-jobs.md](features/37-background-jobs.md)                     |
| 38  | Operator scripts (invite codes, colleges, demo data, admin users, backups)       | Working               | none | [features/38-operator-scripts.md](features/38-operator-scripts.md)                   |
| 39  | Health checks, metrics, logs and error tracking                                  | Working               | none | [features/39-health-and-monitoring.md](features/39-health-and-monitoring.md)         |

## C. Where each feature lives on screen

"Web" means `apps/web/src`. "Mobile" means `apps/mobile/src`. "Admin" means `apps/admin/src`.

| Feature                | Web (route → page folder)                                                                                                                    | Mobile (route file)                                                                                                     | Admin (panel ids and feature folders)                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Sign-up email        | `/sign-in` → `pages/sign-in`, `features/auth`                                                                                                | `routes/sign-in.jsx` → `pages/sign-in`                                                                                  | —                                                                                                                                                       |
| 2 Face sign-up         | `/sign-in`, `/verify/face` (phone link) → `pages/verify`, `features/face-check`, `features/biometric-consent`                                | `routes/sign-in.jsx`, `routes/verify.jsx`                                                                               | `safety.verification-requests`, `features/face-signup-status`                                                                                           |
| 3 ID card              | `/verify`, `/verify/request` → `pages/verify`                                                                                                | `routes/verify.jsx`, `routes/verify-request.jsx`                                                                        | `safety.verification-reviews`, `features/sealed-images`                                                                                                 |
| 4 Sessions             | `/security/not-me` → `pages/security`; `/settings` → `features/account`                                                                      | `routes/settings/index.jsx`                                                                                             | —                                                                                                                                                       |
| 5 Student status       | `/verify` → `pages/verify`, `features/profile-status`                                                                                        | `routes/verify.jsx`                                                                                                     | —                                                                                                                                                       |
| 6 Consents             | `features/notice-consent`, `features/biometric-consent`; `/privacy` → `PrivacyPage`                                                          | `routes/settings/privacy.jsx`                                                                                           | —                                                                                                                                                       |
| 7 Campus               | `features/campus` (nav chip and picker)                                                                                                      | `features/campus`                                                                                                       | `identity.campus-requests`                                                                                                                              |
| 8 Onboarding           | `/onboarding` → `pages/onboarding`, `features/profile-v2`                                                                                    | `routes/onboarding.jsx`                                                                                                 | —                                                                                                                                                       |
| 9 Profiles             | `/profile` → `pages/profile`, `features/profile-fields`, `features/profile-v2`                                                               | `routes/(tabs)/profile.jsx`                                                                                             | —                                                                                                                                                       |
| 10 Photos              | `features/photo-manager`                                                                                                                     | `features/photo-manager`                                                                                                | `safety.photo-reviews`                                                                                                                                  |
| 11 Profile privacy     | `features/profile-privacy`                                                                                                                   | `features/profile-privacy`                                                                                              | —                                                                                                                                                       |
| 12 Discovery           | `/` → `pages/discover`, `features/recommendations-privacy`                                                                                   | `routes/(tabs)/index.jsx`                                                                                               | `discovery.experiments`, `discovery.metrics`, `discovery.fairness`, `features/experiment-start`                                                         |
| 13 Discovery settings  | `features/discovery-settings`, `features/college-privacy`                                                                                    | `features/discovery-settings`                                                                                           | —                                                                                                                                                       |
| 14 Swipes              | `pages/discover`                                                                                                                             | `routes/(tabs)/index.jsx`                                                                                               | —                                                                                                                                                       |
| 15 Matches             | `/matches` → `pages/matches`, `features/match-moment`, `features/unmatch`                                                                    | `routes/(tabs)/matches.jsx`                                                                                             | —                                                                                                                                                       |
| 16 Chat                | `/chats`, `/chats/:conversationId` → `pages/chats`, `pages/chat`, `features/chat-privacy`, `features/composer`                               | `routes/(tabs)/chats.jsx`, `routes/chat/[id].jsx`                                                                       | `safety.chat-flags`, `safety.chat-rules`                                                                                                                |
| 17 Chat games          | `features/games` (inside chat)                                                                                                               | `features/games`                                                                                                        | `chat.game-decks`                                                                                                                                       |
| 18 Club feed           | `/feed`, `/feed/saved`, `/feed/posts/:postId` → `pages/feed`                                                                                 | `routes/(tabs)/feed.jsx`, `routes/feed/saved.jsx`, `routes/feed/posts/[postId].jsx`                                     | `clubs.post-reviews`, `clubs.posts`, `features/post-as-vouch`, `features/post-history`                                                                  |
| 19 Clubs               | `/clubs/:clubId`, `/club-access`, `/club-posting/:clubId`, `/club-guidelines` → `pages/club*`, `features/club-access`, `features/club-claim` | `routes/clubs/[clubId].jsx`, `routes/club-access.jsx`, `routes/club-posting/[clubId].jsx`, `routes/club-guidelines.jsx` | `clubs.club-requests`, `clubs.clubs`, `clubs.clubs-no-campus`, `clubs.club-handovers`, `clubs.club-posters`, `features/club-evidence`                   |
| 20 College Hub         | `/college` → `pages/college`                                                                                                                 | `routes/college.jsx`                                                                                                    | —                                                                                                                                                       |
| 21 Events              | `/events` → `pages/events`, `features/events`                                                                                                | `routes/(tabs)/events.jsx`                                                                                              | `events.host-applications`, `events.approvals`, `events.rating-flags`, `events.categories`, `events.localities`, `features/organiser-document`          |
| 22 Gossip              | `/gossip` → `pages/gossip`, `features/gossip`                                                                                                | `routes/(tabs)/gossip.jsx`                                                                                              | `gossip.urgent`, `gossip.review`, `gossip.reported`, `gossip.nicknames`, `gossip.blocklist`, `features/gossip-corpus`                                   |
| 23 Radar               | `/radar` → `pages/radar`, `features/radar`                                                                                                   | `routes/(tabs)/radar.jsx`                                                                                               | `features/radar-areas`                                                                                                                                  |
| 24 Search              | `/search` → `pages/search`, `features/search`                                                                                                | `routes/(tabs)/search.jsx`                                                                                              | `search.anomalies`                                                                                                                                      |
| 25 Notifications       | `features/notification-settings`                                                                                                             | `features/notification-settings`, push set-up in `app`                                                                  | —                                                                                                                                                       |
| 26 Blocks              | `features/blocked-users`                                                                                                                     | `features/blocked-users`                                                                                                | API `adminUnblock` only; no Admin screen calls it (see known issues)                                                                                    |
| 27 Reports             | `features/content-report`; `/settings/safety` → `SafetyCentrePage`                                                                           | `routes/settings/safety.jsx`                                                                                            | `safety.reports`, `safety.priority-cases`, `safety.content-reports`                                                                                     |
| 28 Bans and appeals    | `/appeal` → `pages/appeal`                                                                                                                   | `routes/appeal.jsx`                                                                                                     | `safety.bans`, `safety.restrictions`, `safety.restrictions-review`, `safety.appeals`                                                                    |
| 29 Deletion and export | `/settings` → `features/account`                                                                                                             | `routes/settings/index.jsx`                                                                                             | `admin.deletions`                                                                                                                                       |
| 30 Grievances          | `/grievance` → `pages/grievance`                                                                                                             | —                                                                                                                       | `admin.grievances`, `admin.lawful-requests`, `features/lawful-request`                                                                                  |
| 31 Safety help         | `/safety/help` → `pages/safety-help`, `features/card-safety`, `features/safety-notices`                                                      | `routes/safety-help.jsx`                                                                                                | —                                                                                                                                                       |
| 32 Appearance          | `features/appearance`                                                                                                                        | `features/appearance`                                                                                                   | —                                                                                                                                                       |
| 33 Landing             | `apps/landing/index.html`                                                                                                                    | —                                                                                                                       | —                                                                                                                                                       |
| 34 Admin console       | —                                                                                                                                            | —                                                                                                                       | `admin.flags`, `admin.audit-log`, `features/admin-auth`, `features/flag-toggle`, `features/panel-action`, `features/panel-form`, `features/user-lookup` |
| 35 Verification queues | —                                                                                                                                            | —                                                                                                                       | `safety.verification-requests`, `safety.verification-reviews`, `safety.face-templates`, `features/face-signup-status`                                   |
| 36 App config          | `apps/web/src/app/App.jsx` (`useFlags`)                                                                                                      | `routes/_layout.jsx`, `pages/update` (forced update screen)                                                             | —                                                                                                                                                       |

Two web routes are for developers and errors only: `/ui-kit` (component showcase) and `*`
(`pages/not-found`).

## D. Every event and who listens to it

An **event** is a short message that says "something happened", for example
`match.created.v1`. One module writes it. Other modules react to it later. See
[01-system-overview.md](01-system-overview.md#6-events-the-outbox-and-background-jobs) for how this works.

The listener lists below come from the `subscribe` block of each module's `manifest.js`. The
emitter (the module that writes the event) was found by searching for the event name in
`apps/api/src/modules`.

| Event                               | Listened to by (module)                                                                                 | Feature |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- | ------- |
| `user.created.v1`                   | profiles                                                                                                | 1, 2    |
| `user.signed_in.v1`                 | notifications                                                                                           | 4       |
| `user.deleted.v1`                   | chat, clubs, discovery, events, gossip, matching, media, notifications, profiles, radar, safety, search | 29      |
| `user.erasure_deferred.v1`          | clubs, gossip, profiles, radar                                                                          | 29      |
| `user.banned.v1`                    | clubs, gossip, identity, matching, radar                                                                | 28      |
| `user.unbanned.v1`                  | gossip, identity, safety                                                                                | 28      |
| `user.warned.v1`                    | notifications                                                                                           | 27      |
| `user.blocked.v1`                   | chat, discovery, matching, notifications                                                                | 26      |
| `user.graduation_changed.v1`        | clubs, notifications, profiles                                                                          | 5       |
| `user.biometric_withdrawn.v1`       | profiles, safety                                                                                        | 6       |
| `user.gossip_consent_withdrawn.v1`  | gossip                                                                                                  | 6, 22   |
| `user.radar_consent_withdrawn.v1`   | radar                                                                                                   | 6, 23   |
| `verification.requested.v1`         | notifications                                                                                           | 2, 35   |
| `verification.face_passed.v1`       | identity, profiles                                                                                      | 2       |
| `verification.student_confirmed.v1` | identity, profiles                                                                                      | 3, 5    |
| `verification.decided.v1`           | identity, profiles                                                                                      | 3, 35   |
| `photo.uploaded.v1`                 | media, profiles                                                                                         | 10      |
| `photo.approved.v1`                 | clubs, discovery, events, profiles                                                                      | 10      |
| `photo.rejected.v1`                 | clubs, events, profiles, safety                                                                         | 10      |
| `profile.onboarded.v1`              | discovery                                                                                               | 8       |
| `profile.updated.v1`                | discovery                                                                                               | 9       |
| `profile.privacy_changed.v1`        | notifications, profiles                                                                                 | 11      |
| `profile.text_flagged.v1`           | safety                                                                                                  | 9       |
| `discovery.settings_changed.v1`     | discovery                                                                                               | 13      |
| `discovery.signals.v1`              | discovery                                                                                               | 12      |
| `deck.served.v1`                    | discovery                                                                                               | 12      |
| `swipe.recorded.v1`                 | discovery, profiles                                                                                     | 14      |
| `match.created.v1`                  | chat, discovery, notifications, profiles, search                                                        | 15      |
| `match.unmatched.v1`                | chat, discovery                                                                                         | 15      |
| `message.created.v1`                | notifications                                                                                           | 16      |
| `message.flagged.v1`                | safety                                                                                                  | 16      |
| `conversation.milestone.v1`         | discovery                                                                                               | 16      |
| `chat.game_started.v1`              | none (kept for metrics and audit)                                                                       | 17      |
| `chat.game_ended.v1`                | none (kept for metrics and audit)                                                                       | 17      |
| `chat.game_nudge.v1`                | notifications                                                                                           | 17      |
| `club.access_decided.v1`            | identity, notifications                                                                                 | 19      |
| `club.grant_expiring.v1`            | identity, notifications                                                                                 | 19      |
| `club.grant_ended.v1`               | none                                                                                                    | 19      |
| `club.post_moderated.v1`            | identity, notifications                                                                                 | 18      |
| `club.post_notified.v1`             | notifications                                                                                           | 18      |
| `club.handover_decided.v1`          | notifications                                                                                           | 19      |
| `event.created.v1`                  | none                                                                                                    | 21      |
| `event.approved.v1`                 | none                                                                                                    | 21      |
| `event.cancelled.v1`                | none                                                                                                    | 21      |
| `event.join_approved.v1`            | none                                                                                                    | 21      |
| `host.approved.v1`                  | none                                                                                                    | 21      |
| `gossip.post_live.v1`               | none                                                                                                    | 22      |
| `gossip.post_held.v1`               | none                                                                                                    | 22      |
| `gossip.post_hidden.v1`             | none                                                                                                    | 22      |
| `gossip.post_blocked.v1`            | none                                                                                                    | 22      |
| `gossip.threat_blocked.v1`          | notifications                                                                                           | 22      |
| `radar.like_received.v1`            | notifications                                                                                           | 23      |
| `radar.anomaly.v1`                  | safety                                                                                                  | 23      |
| `search.anomaly.v1`                 | safety                                                                                                  | 24      |
| `search.discoverability_changed.v1` | none                                                                                                    | 24      |
| `report.created.v1`                 | discovery, notifications                                                                                | 27      |
| `report.content_disabled.v1`        | chat                                                                                                    | 27      |
| `report.sla_alert.v1`               | notifications                                                                                           | 27      |
| `feature.restricted.v1`             | events, gossip, radar, search                                                                           | 28      |
| `feature.restriction_lifted.v1`     | events, gossip                                                                                          | 28      |
| `appeal.decided.v1`                 | none                                                                                                    | 28      |
| `audit.recorded.v1`                 | admin                                                                                                   | 34      |

"None" means no module subscribes in the current code. The event is still written to the
outbox, so it is kept for audit and can be used later. See
[08-known-issues.md](08-known-issues.md).

## E. Every background job and schedule

A **job** is work that the server does later, away from the user's request. A **cron
schedule** is a timer, written as five fields (minute hour day month weekday). For example,
`*/5 * * * *` means "every 5 minutes". The details are in
[features/37-background-jobs.md](features/37-background-jobs.md).

| Module        | Queue      | Jobs                                                                                                                                         | Cron schedules                                                                                                                                                                                           |
| ------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| admin         | `bulk`     | `admin.retentionTick`                                                                                                                        | `admin.retention-tick` 04:19 daily                                                                                                                                                                       |
| chat          | `bulk`     | `chat.gamesSweep`, `chat.gameNudges`, `chat.retentionTick`                                                                                   | `chat.retention-tick` 03:31 daily; `chat.games-sweep` every 5 min; `chat.game-nudges` hourly at :17                                                                                                      |
| clubs         | `bulk`     | `clubs.tick`                                                                                                                                 | `clubs.tick` 03:31 daily                                                                                                                                                                                 |
| discovery     | `fast`     | `discovery.buildDeck`, `discovery.tasteSnapshot`, `discovery.metricsDaily`, `discovery.fairnessMonthly`, `discovery.interactionsMaintenance` | `discovery.taste-snapshot` every 5 min; `discovery.metrics-daily` 00:17 daily; `discovery.fairness-monthly` 01:47 on day 2; `discovery.interactions-maintenance` 03:41 daily                             |
| events        | `bulk`     | `events.tick`                                                                                                                                | `events.tick` every 10 min                                                                                                                                                                               |
| gossip        | `bulk`     | `gossip.moderate`, `gossip.rescan`, `gossip.tick`, `gossip.nightly`                                                                          | `gossip.tick` every 10 min; `gossip.nightly` 03:17 daily                                                                                                                                                 |
| identity      | `bulk`     | `identity.retentionTick`, `identity.graduationTick`, `identity.retention`                                                                    | `identity.retention-tick` 03:41 daily; `identity.graduation-tick` 01:37 daily                                                                                                                            |
| matching      | `bulk`     | `matching.flushPasses`, `matching.writePasses`, `matching.retentionTick`, `matching.purgePasses`                                             | `matching.flush-passes` every 5 seconds (six fields); `matching.retention-tick` 03:23 daily                                                                                                              |
| media         | `media`    | `media.processImage`, `media.retentionTick`, `media.reviewAlert`                                                                             | `media.retention-tick` 03:53 daily; `media.review-alert` hourly at :17                                                                                                                                   |
| notifications | `external` | `notifications.sendPush`, `notifications.checkReceipts`, `notifications.likesDigest`, `notifications.retentionTick`                          | `notifications.likes-digest` 12:53 daily; `notifications.retention-tick` 04:13 daily                                                                                                                     |
| profiles      | `bulk`     | `profiles.photoVisibility`, `profiles.privacyTick`, `profiles.privacyNightly`, `profiles.collegeClusters`, `profiles.simpleRecheck`          | `profiles.privacyTick` every 5 min; `profiles.privacyNightly` 03:41 daily; `profiles.collegeClusters` every 10 min; `profiles.simpleRecheck` hourly at :17 (no work while `onboarding.simple.v1` is off) |
| radar         | `fast`     | `radar.sweep`                                                                                                                                | `radar.sweep` every minute                                                                                                                                                                               |
| safety        | `bulk`     | `safety.slaTick`, `safety.faceTemplateTick`, `safety.retentionTick`                                                                          | `safety.retention-tick` 04:07 daily; `safety.sla-tick` every 5 min; `safety.face-template-tick` every minute                                                                                             |
| search        | `bulk`     | `search.purgeActivity`, `search.tick`                                                                                                        | `search.tick` every 10 min; `search.purgeActivity` 03:23 daily                                                                                                                                           |

The platform itself adds two more schedules in `startWorkers` (`apps/api/src/platform/boot.js`):

- `platform.retention-tick` at 03:17 daily. It deletes old outbox, inbox and deletion-task rows (`RETENTION_CRON`).
- `platform.consistency-check` at 04:37 daily. It checks that events were delivered to every listener (`CONSISTENCY_CRON` in `apps/api/src/platform/jobs/consistency.js`).

That makes 31 schedules in all: 29 from modules and 2 from the platform. All cron times are in
UTC (`upsertJobScheduler(..., { tz: 'UTC' })` in `apps/api/src/platform/jobs.js`).

## F. Every runtime flag

| Flag key                      | Env var that sets its default      | Code default | In `render.free.yaml`       | Feature |
| ----------------------------- | ---------------------------------- | ------------ | --------------------------- | ------- |
| `auth.face_signup.v1`         | `FACE_SIGNUP_ENABLED`              | false        | set by hand (`sync: false`) | 2       |
| `chat.games.nudges`           | `CHAT_GAMES_NUDGES_ENABLED`        | false        | `'false'`                   | 17      |
| `chat.games.v1`               | `CHAT_GAMES_ENABLED`               | false        | `'false'`                   | 17      |
| `club.feed`                   | `FEED_ENABLED`                     | false        | `'false'`                   | 18      |
| `clubs.v1`                    | `CLUBS_ENABLED`                    | false        | `'false'`                   | 19      |
| `college_hub.v1`              | `COLLEGE_HUB_ENABLED`              | false        | `'false'`                   | 7, 20   |
| `discovery.clusters.v1`       | `DISCOVERY_CLUSTERS_ENABLED`       | false        | `'false'`                   | 13      |
| `discovery.college_filter.v1` | `DISCOVERY_COLLEGE_FILTER_ENABLED` | false        | `'false'`                   | 13      |
| `events.private_venues`       | `EVENTS_PRIVATE_VENUES_ENABLED`    | false        | `'false'`                   | 21      |
| `events.trips`                | `EVENTS_TRIPS_ENABLED`             | false        | `'false'`                   | 21      |
| `events.v1`                   | `EVENTS_ENABLED`                   | false        | `'false'`                   | 21      |
| `feed.v2`                     | `FEED_V2_ENABLED`                  | false        | `'false'`                   | 18      |
| `gossip.v1`                   | `GOSSIP_ENABLED`                   | false        | `'false'`                   | 22      |
| `onboarding.v2`               | `ONBOARDING_V2_ENABLED`            | false        | `'false'`                   | 8       |
| `profile.privacy.v1`          | `PROFILE_PRIVACY_ENABLED`          | false        | `'false'`                   | 11      |
| `radar.v1`                    | `RADAR_ENABLED`                    | false        | `'false'`                   | 23      |
| `recs.cf`                     | none (code only)                   | false        | —                           | 12      |
| `recs.experiments`            | none (code only)                   | true         | —                           | 12      |
| `recs.learning`               | none (code only)                   | false        | —                           | 12      |
| `recs.ranking.v1`             | none (code only)                   | true         | —                           | 12      |
| `recs.tracking`               | `RECS_TRACKING_ENABLED`            | true         | `'false'`                   | 12      |
| `search.cross_college`        | `SEARCH_CROSS_COLLEGE_ENABLED`     | false        | `'false'`                   | 24      |
| `search.v1`                   | `SEARCH_ENABLED`                   | false        | `'false'`                   | 24      |

Face sign-up has an extra rule. The stored flag alone never turns it on. See
`apps/api/src/platform/face-signup.js` and [features/02-sign-up-face-check.md](features/02-sign-up-face-check.md).

**Provider switches.** These are not flags, but they decide whether a paid service is used.
They are env variables in `packages/contracts/src/env.js`:

| Env var                    | Choices                        | Code default | What "off" or "dev" means                                                                                                  |
| -------------------------- | ------------------------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL_PROVIDER`           | `console`, `resend`            | `console`    | Codes are written to the server log instead of emailed.                                                                    |
| `SMS_PROVIDER`             | `dev`, `msg91`, `off`          | `dev`        | `dev` logs a fake code; `off` turns SMS steps off.                                                                         |
| `FACE_PROVIDER`            | `dev`, `rekognition`, `off`    | `dev`        | `dev` is a fake face service; `off` turns face steps off.                                                                  |
| `PUSH_PROVIDER`            | `log`, `expo`                  | `log`        | Push messages are only logged.                                                                                             |
| `CAPTCHA_PROVIDER`         | `dev`, `turnstile`             | `dev`        | The bot check always passes.                                                                                               |
| `MODERATION_PROVIDER`      | `dev`, `manual`, `rekognition` | `dev`        | Photo checks: `dev` approves every photo (development only; production refuses it); `manual` sends every photo to a human. |
| `TEXT_MODERATION_PROVIDER` | `openai`, `fake`               | `fake`       | Text checks for Gossip (layer 2). With Gossip on, production refuses to start unless this is `openai` with a key.          |

## G. Real-time socket messages

A **socket** is a connection that stays open, so the server can push messages to the app at
any moment. Vouch uses Socket.IO for this. See
[01-system-overview.md](01-system-overview.md#7-real-time-chat-and-sockets).

| Direction       | Name                  | Feature |
| --------------- | --------------------- | ------- |
| client → server | `message.send`        | 16      |
| client → server | `message.read`        | 16      |
| client → server | `message.delivered`   | 16      |
| client → server | `sync`                | 16      |
| client → server | `auth.refresh`        | 4       |
| client → server | `game.invite`         | 17      |
| client → server | `game.accept`         | 17      |
| client → server | `game.decline`        | 17      |
| client → server | `game.turn`           | 17      |
| client → server | `game.answer`         | 17      |
| client → server | `game.skip`           | 17      |
| client → server | `game.end`            | 17      |
| server → client | `message.new`         | 16      |
| server → client | `match.new`           | 15      |
| server → client | `receipt.updated`     | 16      |
| server → client | `conversation.closed` | 15, 26  |
| server → client | `game.update`         | 17      |
| server → client | `game.reveal`         | 17      |
| server → client | `game.tip`            | 17      |
| server → client | `auth.expired`        | 4       |
| server → client | `auth.revoked`        | 4, 28   |
| server → client | `config.changed`      | 36      |

## H. Every admin panel

The panel ids, names, roles and actions below are exactly what `admin.panels()` returns in each
module.

| Panel id                       | Title                                     | Roles            | Actions                                         | Feature |
| ------------------------------ | ----------------------------------------- | ---------------- | ----------------------------------------------- | ------- |
| `admin.deletions`              | Overdue deletions                         | admin            | —                                               | 29      |
| `admin.flags`                  | Feature flags                             | admin            | —                                               | 34      |
| `admin.audit-log`              | Audit log                                 | admin            | —                                               | 34      |
| `admin.grievances`             | Grievances and takedowns                  | admin            | resolve, reject                                 | 30      |
| `admin.lawful-requests`        | Lawful requests                           | admin            | approve, reject, close                          | 30      |
| `chat.game-decks`              | Chat games: decks (often skipped first)   | admin            | retire                                          | 17      |
| `clubs.club-requests`          | Club access requests                      | moderator, admin | approve, reject                                 | 19      |
| `clubs.clubs`                  | Clubs                                     | admin            | hide, show, verify_faculty, unverify_faculty    | 19      |
| `clubs.clubs-no-campus`        | Clubs without a campus                    | admin            | —                                               | 19      |
| `clubs.club-handovers`         | Club handovers                            | moderator, admin | approve, reject                                 | 19      |
| `clubs.club-posters`           | Club posters                              | admin            | revoke                                          | 19      |
| `clubs.post-reviews`           | Club posts to review                      | moderator, admin | approve, hold, reject                           | 18      |
| `clubs.posts`                  | Club posts                                | moderator, admin | hide, show, pin_all, pin_college, unpin, remove | 18      |
| `discovery.experiments`        | Ranking tests                             | admin            | stop                                            | 12      |
| `discovery.metrics`            | Recommendation metrics                    | admin            | —                                               | 12      |
| `discovery.fairness`           | Fairness report                           | admin            | —                                               | 12      |
| `events.host-applications`     | Events: host applications                 | moderator, admin | approve, needs_info, decline                    | 21      |
| `events.approvals`             | Events: approval queue                    | moderator, admin | approve, request_changes, reject, cancel        | 21      |
| `events.rating-flags`          | Events: "felt unsafe" and rating flags    | moderator, admin | resolve, resolve_pause                          | 21      |
| `events.categories`            | Events: categories and tiers              | admin            | —                                               | 21      |
| `events.localities`            | Events: localities                        | admin            | —                                               | 21      |
| `gossip.urgent`                | Gossip: URGENT threats                    | moderator, admin | hold, restrict, reveal                          | 22      |
| `gossip.review`                | Gossip: posts to review                   | moderator, admin | approve, reject, restrict, reveal               | 22      |
| `gossip.reported`              | Gossip: reported posts                    | moderator, admin | keep, remove, restrict, reveal                  | 22      |
| `gossip.nicknames`             | Gossip: nicknames                         | admin            | off, on, delete                                 | 22      |
| `gossip.blocklist`             | Gossip: blocklist (versioned)             | admin            | remove                                          | 22      |
| `identity.campus-requests`     | Campus change requests                    | moderator, admin | approve, reject                                 | 7       |
| `safety.priority-cases`        | Priority cases                            | moderator, admin | restore, request_verification, warn, hide, ban  | 27      |
| `safety.content-reports`       | Reports on club posts and clubs           | moderator, admin | restore, hide, remove, dismiss                  | 27      |
| `safety.chat-flags`            | Chat flags                                | moderator, admin | confirm, dismiss                                | 16      |
| `safety.chat-rules`            | Chat rule precision                       | moderator, admin | —                                               | 16      |
| `safety.face-templates`        | Face templates not saved                  | moderator, admin | retry                                           | 35      |
| `safety.appeals`               | Appeals                                   | moderator, admin | uphold, overturn                                | 28      |
| `safety.verification-requests` | Face check requests                       | moderator, admin | pass, pass_override, fail                       | 35      |
| `safety.reports`               | Reports                                   | moderator, admin | dismiss, warn, hide, unhide, ban                | 27      |
| `safety.photo-reviews`         | Photo review                              | moderator, admin | approve, reject                                 | 10      |
| `safety.verification-reviews`  | ID verification                           | moderator, admin | approve, approve_override, reject               | 35      |
| `safety.bans`                  | Bans                                      | admin            | lift                                            | 28      |
| `safety.restrictions-review`   | Restrictions to review (Radar and Gossip) | moderator, admin | keep, lift                                      | 28      |
| `safety.restrictions`          | Feature restrictions                      | admin            | lift                                            | 28      |
| `search.anomalies`             | Search: patterns to review                | moderator, admin | reviewed                                        | 24      |

Radar campus areas (`features/radar-areas`) and the face sign-up status card
(`features/face-signup-status`) are special admin screens, not panels.

## I. Database tables

The 116 tables (107 owned by modules plus 9 platform tables; monthly and hash partitions not counted) are explained in
[03-database.md](03-database.md).

## Appendix · Every API endpoint, by feature

"Auth" shows who may call the endpoint. `public` means anyone; `user` means a signed-in member;
`optional` means it works both ways; `admin` means staff. All endpoint definitions are in
`packages/contracts/src/http/*.js`, and the `id` column is the exported name.

<!-- ENDPOINT-APPENDIX:START -->

### 01 · [sign-up-college-email](features/01-sign-up-college-email.md) (2)

| id           | Method | Path              | Auth   |
| ------------ | ------ | ----------------- | ------ |
| `requestOtp` | POST   | `/v1/auth/otp`    | public |
| `verifyOtp`  | POST   | `/v1/auth/verify` | public |

### 02 · [sign-up-face-check](features/02-sign-up-face-check.md) (12)

| id                           | Method | Path                                       | Auth   |
| ---------------------------- | ------ | ------------------------------------------ | ------ |
| `requestSignupPhoneOtp`      | POST   | `/v1/auth/signup/phone/otp`                | public |
| `verifySignupPhone`          | POST   | `/v1/auth/signup/phone/verify`             | public |
| `getMyVerificationRequest`   | GET    | `/v1/me/verification-request`              | user   |
| `startFaceCheck`             | POST   | `/v1/verification/face-check`              | user   |
| `completeFaceCheckFromLink`  | POST   | `/v1/verification/face-check/link/result`  | public |
| `startFaceCheckFromLink`     | POST   | `/v1/verification/face-check/link/start`   | public |
| `createFaceCheckWebLink`     | POST   | `/v1/verification/face-check/web-link`     | user   |
| `completeFaceCheck`          | POST   | `/v1/verification/face-check/{id}/result`  | user   |
| `submitReferencePhoto`       | POST   | `/v1/verification/reference-photo`         | user   |
| `createReferencePhotoUpload` | POST   | `/v1/verification/reference-photo/uploads` | user   |
| `getVerificationStatus`      | GET    | `/v1/verification/status`                  | user   |
| `uploadVerificationImage`    | PUT    | `/v1/verification/uploads/{uploadId}`      | user   |

### 03 · [id-card-verification](features/03-id-card-verification.md) (3)

| id                        | Method | Path                                    | Auth |
| ------------------------- | ------ | --------------------------------------- | ---- |
| `submitIdCard`            | POST   | `/v1/verification/id-card`              | user |
| `createIdCardUploads`     | POST   | `/v1/verification/id-card/uploads`      | user |
| `createIdDocumentUploads` | POST   | `/v1/verification/id-documents/uploads` | user |

### 04 · [sign-in-and-sessions](features/04-sign-in-and-sessions.md) (7)

| id                | Method | Path                       | Auth   |
| ----------------- | ------ | -------------------------- | ------ |
| `logout`          | POST   | `/v1/auth/logout`          | user   |
| `requestPhoneOtp` | POST   | `/v1/auth/phone/otp`       | user   |
| `verifyPhone`     | POST   | `/v1/auth/phone/verify`    | user   |
| `refreshTokens`   | POST   | `/v1/auth/refresh`         | public |
| `securityNotMe`   | POST   | `/v1/auth/security/not-me` | public |
| `listDevices`     | GET    | `/v1/me/devices`           | user   |
| `revokeDevice`    | DELETE | `/v1/me/devices/{id}`      | user   |

### 05 · [student-status-and-graduation](features/05-student-status-and-graduation.md) (4)

| id                   | Method | Path                    | Auth |
| -------------------- | ------ | ----------------------- | ---- |
| `setGradYear`        | POST   | `/v1/me/grad-year`      | user |
| `reverify`           | POST   | `/v1/me/reverify`       | user |
| `requestReverifyOtp` | POST   | `/v1/me/reverify/otp`   | user |
| `getStudentStatus`   | GET    | `/v1/me/student-status` | user |

### 06 · [consents-and-privacy-notice](features/06-consents-and-privacy-notice.md) (8)

| id                         | Method | Path                        | Auth |
| -------------------------- | ------ | --------------------------- | ---- |
| `withdrawBiometricConsent` | DELETE | `/v1/me/consents/biometric` | user |
| `giveBiometricConsent`     | POST   | `/v1/me/consents/biometric` | user |
| `withdrawGossipConsent`    | DELETE | `/v1/me/consents/gossip`    | user |
| `giveGossipConsent`        | POST   | `/v1/me/consents/gossip`    | user |
| `getNoticeConsent`         | GET    | `/v1/me/consents/notice`    | user |
| `acceptNotice`             | POST   | `/v1/me/consents/notice`    | user |
| `withdrawRadarConsent`     | DELETE | `/v1/me/consents/radar`     | user |
| `giveRadarConsent`         | POST   | `/v1/me/consents/radar`     | user |

### 07 · [campus](features/07-campus.md) (6)

| id                         | Method | Path                                      | Auth  |
| -------------------------- | ------ | ----------------------------------------- | ----- |
| `adminListCampusRequests`  | GET    | `/v1/admin/campus-requests`               | admin |
| `adminDecideCampusRequest` | POST   | `/v1/admin/campus-requests/{id}/decision` | admin |
| `getMyCampus`              | GET    | `/v1/me/campus`                           | user  |
| `setMyCampus`              | PUT    | `/v1/me/campus`                           | user  |
| `cancelCampusChange`       | DELETE | `/v1/me/campus/change-requests`           | user  |
| `requestCampusChange`      | POST   | `/v1/me/campus/change-requests`           | user  |

### 08 · [onboarding](features/08-onboarding.md) (3)

| id                   | Method | Path                             | Auth |
| -------------------- | ------ | -------------------------------- | ---- |
| `completeOnboarding` | POST   | `/v1/me/onboarding/complete`     | user |
| `saveOnboardingStep` | PUT    | `/v1/me/onboarding/step`         | user |
| `markActivationSeen` | PUT    | `/v1/me/profile/activation-seen` | user |

### 09 · [profiles](features/09-profiles.md) (6)

| id                     | Method | Path                             | Auth |
| ---------------------- | ------ | -------------------------------- | ---- |
| `getProfileCatalogs`   | GET    | `/v1/catalogs/profile`           | user |
| `getMyProfile`         | GET    | `/v1/me/profile`                 | user |
| `updateMyProfile`      | PATCH  | `/v1/me/profile`                 | user |
| `getProfilePreview`    | GET    | `/v1/me/profile/preview`         | user |
| `deleteProfileSection` | DELETE | `/v1/me/profile/sections/{type}` | user |
| `putProfileSection`    | PUT    | `/v1/me/profile/sections/{type}` | user |

### 10 · [photos-and-moderation](features/10-photos-and-moderation.md) (7)

| id                      | Method | Path                                    | Auth  |
| ----------------------- | ------ | --------------------------------------- | ----- |
| `adminListPhotoReviews` | GET    | `/v1/admin/photo-reviews`               | admin |
| `adminDecidePhoto`      | POST   | `/v1/admin/photo-reviews/{id}/decision` | admin |
| `reorderMyPhotos`       | PUT    | `/v1/me/photos/order`                   | user  |
| `deleteMyPhoto`         | DELETE | `/v1/me/photos/{id}`                    | user  |
| `createUpload`          | POST   | `/v1/media/uploads`                     | user  |
| `confirmUpload`         | POST   | `/v1/media/uploads/{id}/confirm`        | user  |
| `uploadMediaContent`    | PUT    | `/v1/media/uploads/{id}/content`        | user  |

### 11 · [profile-privacy](features/11-profile-privacy.md) (3)

| id                           | Method | Path                                      | Auth |
| ---------------------------- | ------ | ----------------------------------------- | ---- |
| `getProfilePrivacy`          | GET    | `/v1/me/profile-privacy`                  | user |
| `putProfilePrivacy`          | PUT    | `/v1/me/profile-privacy`                  | user |
| `snoozeProfilePrivacyPrompt` | POST   | `/v1/me/profile-privacy/prompt-dismissed` | user |

### 12 · [discovery-and-recommendations](features/12-discovery-and-recommendations.md) (10)

| id                        | Method | Path                                 | Auth  |
| ------------------------- | ------ | ------------------------------------ | ----- |
| `adminListExperiments`    | GET    | `/v1/admin/experiments`              | admin |
| `adminStartExperiment`    | POST   | `/v1/admin/experiments`              | admin |
| `adminStopExperiment`     | POST   | `/v1/admin/experiments/{id}/stop`    | admin |
| `adminGetFairnessReports` | GET    | `/v1/admin/recommendations/fairness` | admin |
| `adminGetRecsMetrics`     | GET    | `/v1/admin/recommendations/metrics`  | admin |
| `getDeck`                 | GET    | `/v1/deck`                           | user  |
| `postDiscoverySignals`    | POST   | `/v1/discovery/signals`              | user  |
| `getPersonalisation`      | GET    | `/v1/me/personalisation`             | user  |
| `putPersonalisation`      | PUT    | `/v1/me/personalisation`             | user  |
| `resetRecommendations`    | POST   | `/v1/me/recommendations/reset`       | user  |

### 13 · [discovery-settings-and-clusters](features/13-discovery-settings-and-clusters.md) (3)

| id                      | Method | Path                        | Auth |
| ----------------------- | ------ | --------------------------- | ---- |
| `listDiscoveryClusters` | GET    | `/v1/discovery/clusters`    | user |
| `getDiscoverySettings`  | GET    | `/v1/me/discovery-settings` | user |
| `putDiscoverySettings`  | PUT    | `/v1/me/discovery-settings` | user |

### 14 · [swipes-and-likes](features/14-swipes-and-likes.md) (2)

| id              | Method | Path                 | Auth |
| --------------- | ------ | -------------------- | ---- |
| `getLikesCount` | GET    | `/v1/me/likes/count` | user |
| `swipe`         | POST   | `/v1/swipes`         | user |

### 15 · [matches](features/15-matches.md) (2)

| id            | Method | Path                       | Auth |
| ------------- | ------ | -------------------------- | ---- |
| `listMatches` | GET    | `/v1/matches`              | user |
| `unmatch`     | POST   | `/v1/matches/{id}/unmatch` | user |

### 16 · [chat](features/16-chat.md) (8)

| id                       | Method | Path                                 | Auth  |
| ------------------------ | ------ | ------------------------------------ | ----- |
| `adminListChatFlags`     | GET    | `/v1/admin/chat-flags`               | admin |
| `adminDecideChatFlag`    | POST   | `/v1/admin/chat-flags/{id}/decision` | admin |
| `adminChatRulePrecision` | GET    | `/v1/admin/chat-rules`               | admin |
| `listConversations`      | GET    | `/v1/conversations`                  | user  |
| `listMessages`           | GET    | `/v1/conversations/{id}/messages`    | user  |
| `getChatSettings`        | GET    | `/v1/me/chat-settings`               | user  |
| `putChatSettings`        | PUT    | `/v1/me/chat-settings`               | user  |
| `exportConversation`     | GET    | `/v1/me/conversations/{id}/export`   | user  |

### 17 · [chat-games](features/17-chat-games.md) (15)

| id                           | Method | Path                                  | Auth  |
| ---------------------------- | ------ | ------------------------------------- | ----- |
| `adminListGamePrompts`       | GET    | `/v1/admin/games/prompts`             | admin |
| `adminCreateGamePrompt`      | POST   | `/v1/admin/games/prompts`             | admin |
| `adminLintGamePrompt`        | POST   | `/v1/admin/games/prompts/lint`        | admin |
| `adminUpdateGamePrompt`      | PUT    | `/v1/admin/games/prompts/{id}`        | admin |
| `adminRetireGamePrompt`      | POST   | `/v1/admin/games/prompts/{id}/retire` | admin |
| `getConversationGame`        | GET    | `/v1/conversations/{id}/game`         | user  |
| `acceptGame`                 | POST   | `/v1/conversations/{id}/game/accept`  | user  |
| `actInGame`                  | POST   | `/v1/conversations/{id}/game/action`  | user  |
| `declineGame`                | POST   | `/v1/conversations/{id}/game/decline` | user  |
| `endGame`                    | POST   | `/v1/conversations/{id}/game/end`     | user  |
| `inviteToGame`               | POST   | `/v1/conversations/{id}/game/invite`  | user  |
| `skipGame`                   | POST   | `/v1/conversations/{id}/game/skip`    | user  |
| `getConversationGameCatalog` | GET    | `/v1/conversations/{id}/games`        | user  |
| `getGameSettings`            | GET    | `/v1/me/game-settings`                | user  |
| `putGameSettings`            | PUT    | `/v1/me/game-settings`                | user  |

### 18 · [club-feed](features/18-club-feed.md) (20)

| id                     | Method | Path                              | Auth  |
| ---------------------- | ------ | --------------------------------- | ----- |
| `adminListPostReviews` | GET    | `/v1/admin/post-reviews`          | admin |
| `adminListPosts`       | GET    | `/v1/admin/posts`                 | admin |
| `adminCreatePost`      | POST   | `/v1/admin/posts`                 | admin |
| `adminDecidePost`      | POST   | `/v1/admin/posts/{id}/decision`   | admin |
| `adminGetPostHistory`  | GET    | `/v1/admin/posts/{id}/history`    | admin |
| `adminPinPost`         | POST   | `/v1/admin/posts/{id}/pin`        | admin |
| `adminRemovePost`      | POST   | `/v1/admin/posts/{id}/removal`    | admin |
| `adminUnpinPost`       | POST   | `/v1/admin/posts/{id}/unpin`      | admin |
| `adminHidePost`        | POST   | `/v1/admin/posts/{id}/visibility` | admin |
| `getFeed`              | GET    | `/v1/feed`                        | user  |
| `getFeedHighlights`    | GET    | `/v1/feed/highlights`             | user  |
| `getFeedPost`          | GET    | `/v1/feed/posts/{id}`             | user  |
| `unmarkInterested`     | DELETE | `/v1/feed/posts/{id}/interest`    | user  |
| `markInterested`       | POST   | `/v1/feed/posts/{id}/interest`    | user  |
| `unlikePost`           | DELETE | `/v1/feed/posts/{id}/like`        | user  |
| `likePost`             | POST   | `/v1/feed/posts/{id}/like`        | user  |
| `unsavePost`           | DELETE | `/v1/feed/posts/{id}/save`        | user  |
| `savePost`             | POST   | `/v1/feed/posts/{id}/save`        | user  |
| `getFeedV2`            | GET    | `/v1/feed/v2`                     | user  |
| `listSavedEvents`      | GET    | `/v1/me/saved-events`             | user  |

### 19 · [clubs](features/19-clubs.md) (49)

| id                            | Method | Path                                      | Auth  |
| ----------------------------- | ------ | ----------------------------------------- | ----- |
| `adminListClubCampuses`       | GET    | `/v1/admin/club-campuses`                 | admin |
| `adminListClubHandovers`      | GET    | `/v1/admin/club-handovers`                | admin |
| `adminDecideClubHandover`     | POST   | `/v1/admin/club-handovers/{id}/decision`  | admin |
| `adminListClubPosters`        | GET    | `/v1/admin/club-posters`                  | admin |
| `adminRevokeClubGrant`        | POST   | `/v1/admin/club-posters/{id}/revoke`      | admin |
| `adminListClubRequests`       | GET    | `/v1/admin/club-requests`                 | admin |
| `adminDecideClubRequest`      | POST   | `/v1/admin/club-requests/{id}/decision`   | admin |
| `adminGetClubRequestEvidence` | GET    | `/v1/admin/club-requests/{id}/evidence`   | admin |
| `adminListClubs`              | GET    | `/v1/admin/clubs`                         | admin |
| `adminCreateClub`             | POST   | `/v1/admin/clubs`                         | admin |
| `adminUpdateClub`             | PATCH  | `/v1/admin/clubs/{id}`                    | admin |
| `adminAssignClubCampus`       | POST   | `/v1/admin/clubs/{id}/campus`             | admin |
| `adminVerifyClubFaculty`      | POST   | `/v1/admin/clubs/{id}/faculty`            | admin |
| `adminHideClub`               | POST   | `/v1/admin/clubs/{id}/visibility`         | admin |
| `renewClubAccess`             | POST   | `/v1/club-access/renewals`                | user  |
| `requestClubAccess`           | POST   | `/v1/club-access/requests`                | user  |
| `createClubAccessUpload`      | POST   | `/v1/club-access/uploads`                 | user  |
| `listClubDirectory`           | GET    | `/v1/club-directory`                      | user  |
| `redeemClubInvite`            | POST   | `/v1/club-invites/redeem`                 | user  |
| `listClubs`                   | GET    | `/v1/clubs`                               | user  |
| `getClub`                     | GET    | `/v1/clubs/{id}`                          | user  |
| `listClubEvents`              | GET    | `/v1/clubs/{id}/events`                   | user  |
| `createClubEvent`             | POST   | `/v1/clubs/{id}/events`                   | user  |
| `unfollowClub`                | DELETE | `/v1/clubs/{id}/follow`                   | user  |
| `setClubNotify`               | PATCH  | `/v1/clubs/{id}/follow`                   | user  |
| `followClub`                  | POST   | `/v1/clubs/{id}/follow`                   | user  |
| `cancelClubHandover`          | DELETE | `/v1/clubs/{id}/handover`                 | user  |
| `nominateClubSuccessor`       | POST   | `/v1/clubs/{id}/handover`                 | user  |
| `createClubInvite`            | POST   | `/v1/clubs/{id}/invites`                  | user  |
| `revokeClubInvite`            | DELETE | `/v1/clubs/{id}/invites/{inviteId}`       | user  |
| `listClubMembers`             | GET    | `/v1/clubs/{id}/members`                  | user  |
| `removeClubMember`            | DELETE | `/v1/clubs/{id}/members/{memberId}`       | user  |
| `renewClubMember`             | POST   | `/v1/clubs/{id}/members/{memberId}/renew` | user  |
| `unmuteClub`                  | DELETE | `/v1/clubs/{id}/mute`                     | user  |
| `muteClub`                    | POST   | `/v1/clubs/{id}/mute`                     | user  |
| `updateClubPage`              | PATCH  | `/v1/clubs/{id}/page`                     | user  |
| `createClubPageUpload`        | POST   | `/v1/clubs/{id}/page-uploads`             | user  |
| `createClubPostUpload`        | POST   | `/v1/clubs/{id}/post-uploads`             | user  |
| `listClubPosts`               | GET    | `/v1/clubs/{id}/posts`                    | user  |
| `createClubPost`              | POST   | `/v1/clubs/{id}/posts`                    | user  |
| `deleteClubPost`              | DELETE | `/v1/clubs/{id}/posts/{postId}`           | user  |
| `updateClubPost`              | PATCH  | `/v1/clubs/{id}/posts/{postId}`           | user  |
| `unpinClubPost`               | DELETE | `/v1/clubs/{id}/posts/{postId}/pin`       | user  |
| `pinClubPost`                 | POST   | `/v1/clubs/{id}/posts/{postId}/pin`       | user  |
| `getClubTeam`                 | GET    | `/v1/clubs/{id}/team`                     | user  |
| `getMyClubAccess`             | GET    | `/v1/me/club-access`                      | user  |
| `listMyClubPosts`             | GET    | `/v1/me/club-posts`                       | user  |
| `listFollowedClubs`           | GET    | `/v1/me/followed-clubs`                   | user  |
| `listMutedClubs`              | GET    | `/v1/me/muted-clubs`                      | user  |

### 21 · [events](features/21-events.md) (37)

| id                                | Method | Path                                               | Auth  |
| --------------------------------- | ------ | -------------------------------------------------- | ----- |
| `adminListEventApprovals`         | GET    | `/v1/admin/events/approvals`                       | admin |
| `adminListEventCategories`        | GET    | `/v1/admin/events/categories`                      | admin |
| `adminPutEventCategory`           | PUT    | `/v1/admin/events/categories/{key}`                | admin |
| `adminListHostApplications`       | GET    | `/v1/admin/events/host-applications`               | admin |
| `adminDecideHostApplication`      | POST   | `/v1/admin/events/host-applications/{id}/decision` | admin |
| `adminGetHostApplicationDocument` | GET    | `/v1/admin/events/host-applications/{id}/document` | admin |
| `adminListEventLocalities`        | GET    | `/v1/admin/events/localities`                      | admin |
| `adminPutEventLocality`           | PUT    | `/v1/admin/events/localities/{id}`                 | admin |
| `adminListEventRatingFlags`       | GET    | `/v1/admin/events/rating-flags`                    | admin |
| `adminResolveEventRatingFlag`     | POST   | `/v1/admin/events/rating-flags/{id}/resolve`       | admin |
| `adminListEventAddressAccess`     | GET    | `/v1/admin/events/{id}/address-access`             | admin |
| `adminCancelEvent`                | POST   | `/v1/admin/events/{id}/cancel`                     | admin |
| `adminDecideEvent`                | POST   | `/v1/admin/events/{id}/decision`                   | admin |
| `listEvents`                      | GET    | `/v1/events`                                       | user  |
| `createEvent`                     | POST   | `/v1/events`                                       | user  |
| `getEventsConfig`                 | GET    | `/v1/events/config`                                | user  |
| `listMyEvents`                    | GET    | `/v1/events/mine`                                  | user  |
| `createEventUpload`               | POST   | `/v1/events/uploads`                               | user  |
| `getEvent`                        | GET    | `/v1/events/{eventId}`                             | user  |
| `updateEvent`                     | PATCH  | `/v1/events/{eventId}`                             | user  |
| `getEventAddress`                 | GET    | `/v1/events/{eventId}/address`                     | user  |
| `markEventAttendance`             | POST   | `/v1/events/{eventId}/attendance`                  | user  |
| `putEventAttendance`              | PUT    | `/v1/events/{eventId}/attendance`                  | user  |
| `listEventAttendees`              | GET    | `/v1/events/{eventId}/attendees`                   | user  |
| `removeEventAttendee`             | DELETE | `/v1/events/{eventId}/attendees/{userId}`          | user  |
| `cancelEvent`                     | POST   | `/v1/events/{eventId}/cancel`                      | user  |
| `cancelEventJoin`                 | DELETE | `/v1/events/{eventId}/join`                        | user  |
| `requestEventJoin`                | POST   | `/v1/events/{eventId}/join`                        | user  |
| `rateEventHost`                   | POST   | `/v1/events/{eventId}/ratings`                     | user  |
| `listEventJoinRequests`           | GET    | `/v1/events/{eventId}/requests`                    | user  |
| `decideEventJoinRequests`         | POST   | `/v1/events/{eventId}/requests/decision`           | user  |
| `getEventV2`                      | GET    | `/v1/events/{eventId}/v2`                          | user  |
| `updateEventV2`                   | PATCH  | `/v1/events/{eventId}/v2`                          | user  |
| `getEventSettings`                | GET    | `/v1/me/event-settings`                            | user  |
| `putEventSettings`                | PUT    | `/v1/me/event-settings`                            | user  |
| `getEventHost`                    | GET    | `/v1/me/host`                                      | user  |
| `applyAsHost`                     | POST   | `/v1/me/host-application`                          | user  |

### 22 · [gossip](features/22-gossip.md) (28)

| id                               | Method | Path                                      | Auth  |
| -------------------------------- | ------ | ----------------------------------------- | ----- |
| `adminListGossipBlocklist`       | GET    | `/v1/admin/gossip/blocklist`              | admin |
| `adminAddGossipBlocklistTerm`    | POST   | `/v1/admin/gossip/blocklist`              | admin |
| `adminRemoveGossipBlocklistTerm` | DELETE | `/v1/admin/gossip/blocklist/{id}`         | admin |
| `adminUpdateGossipBlocklistTerm` | PUT    | `/v1/admin/gossip/blocklist/{id}`         | admin |
| `adminListGossipColleges`        | GET    | `/v1/admin/gossip/colleges`               | admin |
| `adminExportGossipCorpus`        | GET    | `/v1/admin/gossip/corpus-export`          | admin |
| `adminListGossipNicknames`       | GET    | `/v1/admin/gossip/nicknames`              | admin |
| `adminCreateGossipNickname`      | POST   | `/v1/admin/gossip/nicknames`              | admin |
| `adminDeleteGossipNickname`      | DELETE | `/v1/admin/gossip/nicknames/{id}`         | admin |
| `adminUpdateGossipNickname`      | PATCH  | `/v1/admin/gossip/nicknames/{id}`         | admin |
| `adminListGossipPosts`           | GET    | `/v1/admin/gossip/posts`                  | admin |
| `adminRevealGossipAuthor`        | POST   | `/v1/admin/gossip/posts/{id}/author`      | admin |
| `adminDecideGossipPost`          | POST   | `/v1/admin/gossip/posts/{id}/decision`    | admin |
| `adminHoldGossipPost`            | POST   | `/v1/admin/gossip/posts/{id}/legal-hold`  | admin |
| `adminRemoveGossipPost`          | POST   | `/v1/admin/gossip/posts/{id}/removal`     | admin |
| `adminRestrictGossipAuthor`      | POST   | `/v1/admin/gossip/posts/{id}/restriction` | admin |
| `listGossip`                     | GET    | `/v1/gossip`                              | user  |
| `listGossipNicknames`            | GET    | `/v1/gossip/nicknames`                    | user  |
| `createGossipPost`               | POST   | `/v1/gossip/posts`                        | user  |
| `deleteGossipPost`               | DELETE | `/v1/gossip/posts/{id}`                   | user  |
| `deleteGossipReaction`           | DELETE | `/v1/gossip/posts/{id}/reaction`          | user  |
| `putGossipReaction`              | PUT    | `/v1/gossip/posts/{id}/reaction`          | user  |
| `reportGossipPost`               | POST   | `/v1/gossip/posts/{id}/report`            | user  |
| `precheckGossip`                 | PUT    | `/v1/gossip/precheck`                     | user  |
| `getGossipSupport`               | GET    | `/v1/gossip/support`                      | user  |
| `getGossipSettings`              | GET    | `/v1/me/gossip-settings`                  | user  |
| `putGossipSettings`              | PUT    | `/v1/me/gossip-settings`                  | user  |
| `listMyGossipPosts`              | GET    | `/v1/me/gossip/posts`                     | user  |

### 23 · [radar](features/23-radar.md) (21)

| id                     | Method | Path                                  | Auth  |
| ---------------------- | ------ | ------------------------------------- | ----- |
| `adminListRadarAreas`  | GET    | `/v1/admin/radar/areas`               | admin |
| `adminDeleteRadarArea` | DELETE | `/v1/admin/radar/areas/{id}`          | admin |
| `adminPutRadarArea`    | PUT    | `/v1/admin/radar/areas/{id}`          | admin |
| `getRadarSettings`     | GET    | `/v1/me/radar-settings`               | user  |
| `putRadarSettings`     | PUT    | `/v1/me/radar-settings`               | user  |
| `listRadarLikes`       | GET    | `/v1/me/radar/likes`                  | user  |
| `listPrivateZones`     | GET    | `/v1/me/radar/private-zones`          | user  |
| `deletePrivateZone`    | DELETE | `/v1/me/radar/private-zones/{zoneId}` | user  |
| `createPrivateZone`    | PUT    | `/v1/me/radar/private-zones/{zoneId}` | user  |
| `getRadarMap`          | GET    | `/v1/radar/map`                       | user  |
| `getRadarNearby`       | GET    | `/v1/radar/nearby`                    | user  |
| `sendRadarPosition`    | PUT    | `/v1/radar/position`                  | user  |
| `disableRadarPresence` | DELETE | `/v1/radar/presence`                  | user  |
| `getRadarPresence`     | GET    | `/v1/radar/presence`                  | user  |
| `enableRadarPresence`  | PUT    | `/v1/radar/presence`                  | user  |
| `searchRadar`          | POST   | `/v1/radar/search`                    | user  |
| `stopRadarSession`     | DELETE | `/v1/radar/session`                   | user  |
| `getRadarSession`      | GET    | `/v1/radar/session`                   | user  |
| `startRadarSession`    | POST   | `/v1/radar/session`                   | user  |
| `swipeRadar`           | POST   | `/v1/radar/swipes`                    | user  |
| `waveAtRadarCard`      | POST   | `/v1/radar/waves`                     | user  |

### 24 · [search](features/24-search.md) (8)

| id                         | Method | Path                                     | Auth  |
| -------------------------- | ------ | ---------------------------------------- | ----- |
| `adminListSearchAnomalies` | GET    | `/v1/admin/search/anomalies`             | admin |
| `adminGetSearchAnomaly`    | GET    | `/v1/admin/search/anomalies/{id}`        | admin |
| `adminReviewSearchAnomaly` | POST   | `/v1/admin/search/anomalies/{id}/review` | admin |
| `getSearchSettings`        | GET    | `/v1/me/search-settings`                 | user  |
| `putSearchSettings`        | PUT    | `/v1/me/search-settings`                 | user  |
| `getSearchFilters`         | GET    | `/v1/search/filters`                     | user  |
| `likeFromSearch`           | POST   | `/v1/search/like/{targetId}`             | user  |
| `searchPeople`             | GET    | `/v1/search/people`                      | user  |

### 25 · [notifications](features/25-notifications.md) (3)

| id                     | Method | Path                        | Auth |
| ---------------------- | ------ | --------------------------- | ---- |
| `registerDevice`       | POST   | `/v1/devices`               | user |
| `getNotificationPrefs` | GET    | `/v1/me/notification-prefs` | user |
| `putNotificationPrefs` | PUT    | `/v1/me/notification-prefs` | user |

### 26 · [blocks](features/26-blocks.md) (4)

| id             | Method | Path                               | Auth  |
| -------------- | ------ | ---------------------------------- | ----- |
| `adminUnblock` | POST   | `/v1/admin/users/{userId}/unblock` | admin |
| `blockUser`    | POST   | `/v1/blocks`                       | user  |
| `unblockUser`  | DELETE | `/v1/blocks/{userId}`              | user  |
| `listMyBlocks` | GET    | `/v1/me/blocks`                    | user  |

### 27 · [reports-and-warnings](features/27-reports-and-warnings.md) (9)

| id                        | Method | Path                                     | Auth  |
| ------------------------- | ------ | ---------------------------------------- | ----- |
| `adminListContentReports` | GET    | `/v1/admin/content-reports`              | admin |
| `adminActOnContentReport` | POST   | `/v1/admin/content-reports/{id}/actions` | admin |
| `adminListReports`        | GET    | `/v1/admin/reports`                      | admin |
| `adminGetReport`          | GET    | `/v1/admin/reports/{id}`                 | admin |
| `adminActOnReport`        | POST   | `/v1/admin/reports/{id}/actions`         | admin |
| `listMyWarnings`          | GET    | `/v1/me/warnings`                        | user  |
| `acknowledgeWarning`      | POST   | `/v1/me/warnings/{id}/ack`               | user  |
| `reportUser`              | POST   | `/v1/reports`                            | user  |
| `reportContent`           | POST   | `/v1/reports/content`                    | user  |

### 28 · [bans-restrictions-appeals](features/28-bans-restrictions-appeals.md) (12)

| id                       | Method | Path                                 | Auth   |
| ------------------------ | ------ | ------------------------------------ | ------ |
| `adminListAppeals`       | GET    | `/v1/admin/appeals`                  | admin  |
| `adminDecideAppeal`      | POST   | `/v1/admin/appeals/{id}/decision`    | admin  |
| `adminListBans`          | GET    | `/v1/admin/bans`                     | admin  |
| `adminCreateBan`         | POST   | `/v1/admin/bans`                     | admin  |
| `adminLiftBan`           | POST   | `/v1/admin/bans/{id}/lift`           | admin  |
| `adminListRestrictions`  | GET    | `/v1/admin/restrictions`             | admin  |
| `adminCreateRestriction` | POST   | `/v1/admin/restrictions`             | admin  |
| `adminGetRestriction`    | GET    | `/v1/admin/restrictions/{id}`        | admin  |
| `adminLiftRestriction`   | POST   | `/v1/admin/restrictions/{id}/lift`   | admin  |
| `adminReviewRestriction` | POST   | `/v1/admin/restrictions/{id}/review` | admin  |
| `submitAppeal`           | POST   | `/v1/appeals`                        | public |
| `getAppealStatus`        | POST   | `/v1/appeals/status`                 | public |

### 29 · [account-deletion-and-export](features/29-account-deletion-and-export.md) (3)

| id                          | Method | Path                          | Auth  |
| --------------------------- | ------ | ----------------------------- | ----- |
| `adminListOverdueDeletions` | GET    | `/v1/admin/deletions/overdue` | admin |
| `deleteAccount`             | DELETE | `/v1/me`                      | user  |
| `exportData`                | GET    | `/v1/me/export`               | user  |

### 30 · [grievances-and-lawful-requests](features/30-grievances-and-lawful-requests.md) (8)

| id                         | Method | Path                                      | Auth   |
| -------------------------- | ------ | ----------------------------------------- | ------ |
| `adminListGrievances`      | GET    | `/v1/admin/grievances`                    | admin  |
| `adminResolveGrievance`    | POST   | `/v1/admin/grievances/{id}/resolution`    | admin  |
| `adminListLawfulRequests`  | GET    | `/v1/admin/lawful-requests`               | admin  |
| `adminCreateLawfulRequest` | POST   | `/v1/admin/lawful-requests`               | admin  |
| `adminCloseLawfulRequest`  | POST   | `/v1/admin/lawful-requests/{id}/close`    | admin  |
| `adminDecideLawfulRequest` | POST   | `/v1/admin/lawful-requests/{id}/decision` | admin  |
| `adminGetLawfulPackage`    | GET    | `/v1/admin/lawful-requests/{id}/package`  | admin  |
| `submitGrievance`          | POST   | `/v1/public/grievances`                   | public |

### 34 · [admin-console](features/34-admin-console.md) (7)

| id                  | Method | Path                       | Auth   |
| ------------------- | ------ | -------------------------- | ------ |
| `adminListAuditLog` | GET    | `/v1/admin/audit-log`      | admin  |
| `adminLogin`        | POST   | `/v1/admin/auth/login`     | public |
| `adminLogout`       | POST   | `/v1/admin/auth/logout`    | admin  |
| `adminListFlags`    | GET    | `/v1/admin/flags`          | admin  |
| `adminPutFlag`      | PUT    | `/v1/admin/flags/{key}`    | admin  |
| `adminListPanels`   | GET    | `/v1/admin/panels`         | admin  |
| `adminGetUser`      | GET    | `/v1/admin/users/{userId}` | admin  |

### 35 · [admin-verification-queues](features/35-admin-verification-queues.md) (10)

| id                                 | Method | Path                                                | Auth  |
| ---------------------------------- | ------ | --------------------------------------------------- | ----- |
| `adminGetFaceSignupStatus`         | GET    | `/v1/admin/face-signup`                             | admin |
| `adminListFaceTemplateFailures`    | GET    | `/v1/admin/face-templates/failed`                   | admin |
| `adminRetryFaceTemplate`           | POST   | `/v1/admin/face-templates/{id}/retry`               | admin |
| `adminListVerificationColleges`    | GET    | `/v1/admin/verification-colleges`                   | admin |
| `adminListVerificationRequests`    | GET    | `/v1/admin/verification-requests`                   | admin |
| `adminDecideVerificationRequest`   | POST   | `/v1/admin/verification-requests/{id}/decision`     | admin |
| `adminGetVerificationRequestImage` | GET    | `/v1/admin/verification-requests/{id}/image`        | admin |
| `adminListVerificationReviews`     | GET    | `/v1/admin/verification-reviews`                    | admin |
| `adminDecideVerification`          | POST   | `/v1/admin/verification-reviews/{id}/decision`      | admin |
| `adminGetVerificationImage`        | GET    | `/v1/admin/verification-reviews/{id}/images/{kind}` | admin |

### 36 · [app-config](features/36-app-config.md) (1)

| id          | Method | Path         | Auth     |
| ----------- | ------ | ------------ | -------- |
| `getConfig` | GET    | `/v1/config` | optional |

Total: **321** endpoints.

<!-- ENDPOINT-APPENDIX:END -->
