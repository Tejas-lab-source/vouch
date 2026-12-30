# 03 · The database, Redis and file storage

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page explains where Vouch keeps its data. It was written from the **real schema**: all 124
migrations were run on an empty PostgreSQL 17 (`node apps/api/migrations/run.js up`), and the
tables, columns and foreign keys were then read from the live database. So this page matches
the code, not old docs.

## 1. Words you need

- A **table** is like a spreadsheet tab. A **row** is one line in it. A **column** is one field,
  such as `created_at`.
- A **primary key (PK)** is the column that makes each row unique, usually `id`.
- A **foreign key (FK)** is a column that points to a row in another table. The database
  refuses a pointer to a row that does not exist.
- A **schema** is a folder of tables. Vouch has one schema per module (`identity`, `chat`, …)
  plus `platform`.
- A **migration** is a small script that changes the tables, in order, one step at a time.
  Module migrations live in `apps/api/src/modules/<module>/migrations/`. Platform migrations
  live in `apps/api/migrations/platform/`. `apps/api/migrations/run.js` runs them all.
- A **partition** is one table split into several hidden pieces, so very large tables stay fast.
  `chat.messages` is split by hash into pieces `messages_p0` … `messages_p15`.
  `discovery.interactions` is split by month (`interactions_y2026m11`, …).

## 2. The big rules

1. **One schema per module, one database role per module.** `apps/api/src/platform/db.js`
   runs every transaction as `vouch_<module>` (`SET LOCAL ROLE`, ADR 0010). A module can only
   touch its own tables.
2. **No foreign keys across modules.** All 45 foreign keys stay inside one schema. For example,
   `chat.conversations.user_low` holds a user id, but there is no FK to `identity.users`. When a
   user is deleted, each module cleans its own rows after the `user.deleted.v1` event (feature
   29). The dotted lines in the diagrams below mean "holds the id, but no FK".
3. **Two ids for a user.** `identity.users.id` is internal and never leaves the server.
   `identity.users.public_id` is what apps see. Example: a library's barcode number (internal)
   and your library card name (public).
4. **Personal data is hashed or encrypted.** See section 5.

Table count: **116 tables** (107 in module schemas plus 9 in `platform`). Partitions are not
counted.

| Schema      | Tables | Schema          | Tables |
| ----------- | ------ | --------------- | ------ |
| `admin`     | 7      | `matching`      | 2      |
| `chat`      | 8      | `media`         | 1      |
| `clubs`     | 16     | `notifications` | 2      |
| `discovery` | 12     | `platform`      | 9      |
| `events`    | 11     | `profiles`      | 3      |
| `gossip`    | 9      | `radar`         | 3      |
| `identity`  | 13     | `safety`        | 17     |
|             |        | `search`        | 3      |

## 3. Diagrams and tables by module

Each diagram shows the most important columns, not all of them. The full column lists follow
each diagram.

### 3.1 Platform (shared) and identity

```mermaid
erDiagram
  campus_clusters ||--o{ colleges : "cluster_id"
  colleges ||--o{ campuses : "college_id"
  invite_codes ||--o{ users : "invite_code_id"
  users ||--o{ devices : "user_id"
  users ||--o{ auth_sessions : "user_id"
  devices ||--o{ auth_sessions : "device_id"
  users ||--o{ consents : "user_id"
  users ||--o{ security_actions : "user_id"
  users ||--o{ legal_holds : "user_id"
  users ||--o{ appeal_tokens : "user_id"
  users ||--o{ campus_change_requests : "user_id"
  colleges ||..o{ users : "college_id (no FK)"
  users {
    uuid id PK
    text public_id
    bytea email_hmac
    bytea email_enc
    bytea phone_hmac
    text status
    date birth_date
    int grad_year
    text verification_method
  }
  colleges {
    uuid id PK
    text name
    text_array email_domains
    bool active
  }
  auth_sessions {
    uuid id PK
    uuid family_id
    bytea token_hash
    timestamptz expires_at
    timestamptz revoked_at
  }
```

| Table                                              | What it stores                                                      | Important columns                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform.colleges`                                | Colleges that may join, and their email domains.                    | `email_domains` (array, e.g. `{"fakecollege.edu.in"}`), `cluster_id`, `active`, `short_name`                                                                                                                    |
| `platform.campuses`                                | Campuses of a college.                                              | `college_id`, `name`, `slug`                                                                                                                                                                                    |
| `platform.campus_clusters`                         | Groups of nearby colleges (a city).                                 | `name`, `city`                                                                                                                                                                                                  |
| `platform.feature_flags`                           | The on/off switches.                                                | `key`, `enabled`, `rules` (JSON)                                                                                                                                                                                |
| `platform.outbox`                                  | Events waiting to be delivered.                                     | `name`, `version`, `payload`, `trace_id`, `published_at`                                                                                                                                                        |
| `platform.inbox`                                   | Which consumer already handled which event.                         | `consumer`, `event_id`                                                                                                                                                                                          |
| `platform.deletion_tasks`                          | Per-module progress of an account deletion.                         | `user_id`, `module`, `completed_at`                                                                                                                                                                             |
| `platform.pii_access_log`                          | Every decryption of personal data (who, why).                       | `subject_id`, `data_kind`, `purpose`, `actor_type`, `actor_id`                                                                                                                                                  |
| `platform.backup_runs`                             | Records of database backups.                                        | `environment`, `object_key`, `bytes`                                                                                                                                                                            |
| `identity.users`                                   | One row per account.                                                | `public_id`, `email_hmac`, `email_enc`, `phone_hmac`, `phone_enc`, `status`, `birth_date`, `grad_year`, `college_id`, `campus_id`, `verification_method`, `graduation_status`, `face_upgraded_at`, `deleted_at` |
| `identity.devices`                                 | Each phone or browser a user signed in from.                        | `platform`, `push_token`, `app_version`, `install_hash`, `revoked_at`                                                                                                                                           |
| `identity.auth_sessions`                           | Refresh tokens (hashed), grouped in "families".                     | `family_id`, `token_hash`, `replaced_by`, `expires_at`, `revoked_reason`                                                                                                                                        |
| `identity.consents`                                | Which privacy notice and purposes a user accepted.                  | `notice_version`, `purposes`, `granted_at`, `withdrawn_at`                                                                                                                                                      |
| `identity.invite_codes`                            | Invite codes for invite-only colleges (hashed).                     | `code_hash`, `college_id`, `max_uses`, `uses`, `expires_at`                                                                                                                                                     |
| `identity.security_actions`                        | One-time "this wasn't me" links.                                    | `kind`, `token_hash`, `expires_at`, `used_at`                                                                                                                                                                   |
| `identity.banned_emails`, `identity.banned_phones` | Hashes of banned contacts, so a banned person cannot sign up again. | `ban_id`, `email_hmac` / `phone_hmac`, `expires_at`                                                                                                                                                             |
| `identity.deleted_accounts`                        | Hashes of deleted accounts' contacts.                               | `email_hmac`, `phone_hmac`, `deleted_at`                                                                                                                                                                        |
| `identity.retained_contacts`                       | Encrypted contacts kept for a limited time after deletion (legal).  | `email_enc`, `phone_enc`, `purge_after`                                                                                                                                                                         |
| `identity.legal_holds`                             | "Do not delete yet" holds placed for a legal reason.                | `reason`, `reference`, `placed_by`, `released_at`                                                                                                                                                               |
| `identity.appeal_tokens`                           | Tokens that let a banned user appeal without signing in.            | `token_hash`, `expires_at`                                                                                                                                                                                      |
| `identity.campus_change_requests`                  | Requests to move to another campus.                                 | `from_campus_id`, `to_campus_id`, `status`, `reviewed_by`                                                                                                                                                       |

### 3.2 Profiles and media

```mermaid
erDiagram
  profiles ||--o{ photos : "user_id"
  profiles ||--o{ profile_sections : "user_id"
  uploads ||..o| photos : "upload_id (no FK)"
  profiles {
    uuid user_id PK
    text name
    text gender
    text_array interested_in
    text status
    text visibility_mode
    bool only_my_college
    timestamptz activated_at
  }
  photos {
    uuid id PK
    uuid user_id FK
    uuid upload_id
    text status
    int position
    text key_1080
    text key_400
    text location
  }
  profile_sections {
    uuid user_id FK
    text type
    jsonb data
    int position
  }
  uploads {
    uuid id PK
    uuid user_id
    text raw_key
    text status
    text purpose
    text photo_key
  }
```

| Table                       | What it stores                                     | Important columns                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles.profiles`         | The dating profile.                                | `name`, `gender`, `interested_in`, `bio`, `birth_date`, `min_age`/`max_age`, `status`, `looking_for`, `interests`, `languages`, `height_cm`, `course`, `onboarding_step`, `visibility_mode`, `visible_fields`, `college_filter`, `college_visibility`, `discovery_cluster_id`, `activated_at`, `verified_students_only`, `hidden_reasons` |
| `profiles.photos`           | A user's photos (2–6, see `PHOTOS_MAX`).           | `status`, `position`, `key_1080`, `key_400`, `location` (public or private storage), `face_match`                                                                                                                                                                                                                                         |
| `profiles.profile_sections` | Extra blocks such as prompts, stored as JSON.      | `type`, `schema_version`, `data`, `position`                                                                                                                                                                                                                                                                                              |
| `media.uploads`             | Every file upload and where it is in the pipeline. | `raw_key`, `content_type`, `max_bytes`, `status`, `error_code`, `purpose` (profile photo, club logo, post image, …), `photo_key`                                                                                                                                                                                                          |

### 3.3 Matching and chat

```mermaid
erDiagram
  swipes }o..|| matches : "pair, no FK"
  matches ||..|| conversations : "match_id (no FK)"
  conversations ||--o{ messages : "conversation_id"
  conversations ||--o{ read_cursors : "conversation_id"
  conversations ||--o{ games : "conversation_id"
  conversations ||--o{ game_nudges : "conversation_id"
  swipes {
    uuid swiper_id
    uuid target_id
    text direction
    text source
    timestamptz created_at
  }
  matches {
    uuid id PK
    uuid user_low
    uuid user_high
    timestamptz unmatched_at
    timestamptz anonymised_at
  }
  conversations {
    uuid id PK
    uuid match_id
    uuid user_low
    uuid user_high
    bigint last_seq
    timestamptz closed_at
  }
  messages {
    uuid conversation_id FK
    bigint seq
    uuid sender_id
    uuid client_msg_id
    text kind
    text body
  }
```

`user_low` and `user_high` are the two user ids sorted, so a pair is always stored the same way
(`canonicalPair` in `apps/api/src/modules/matching/domain/pair.js`).

| Table                                                                       | What it stores                              | Important columns                                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `matching.swipes`                                                           | Likes and passes.                           | `swiper_id`, `target_id`, `direction`, `source` (`deck`, `radar`, `search`)                           |
| `matching.matches`                                                          | One row per matched pair.                   | `user_low`, `user_high`, `unmatched_at`, `anonymised_at`                                              |
| `chat.conversations`                                                        | One chat per match.                         | `match_id`, `last_seq`, `closed_at`, `low_sent`/`high_sent`, `milestones`                             |
| `chat.messages`                                                             | Messages (hash-partitioned into 16 pieces). | `seq` (1, 2, 3 … per conversation), `client_msg_id` (stops duplicates), `kind`, `body`, `disabled_at` |
| `chat.read_cursors`                                                         | How far each person has read and received.  | `last_read_seq`, `last_delivered_seq`                                                                 |
| `chat.member_settings`                                                      | Per-user chat settings.                     | `share_read_receipts`                                                                                 |
| `chat.games`, `chat.game_prompts`, `chat.game_settings`, `chat.game_nudges` | Chat games (feature 17).                    | `game`, `status`, `state`, `inviter_id`, `invitee_id`; prompts have `text`, `deck`, `lang`, `status`  |

### 3.4 Discovery (the deck and recommendations)

```mermaid
erDiagram
  experiments ||--o{ experiment_assignments : "experiment_id"
  cf_models ||--o{ user_vectors : "model_version"
  interactions {
    uuid user_id
    uuid target_id
    text kind
    int dwell
    int position
  }
  experiments {
    uuid id PK
    text name
    jsonb variants
    text status
  }
  user_vectors {
    int model_version FK
    uuid user_id
    real_array vector
    real_array appeal
  }
  taste_counts {
    uuid user_id
    text feature
    int shown
    int liked
  }
```

| Table                                                                           | What it stores                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `discovery.interactions` (monthly partitions)                                   | What was shown and what the user did (seen, liked, passed, dwell time). |
| `discovery.interactions_held`                                                   | Interactions held back while the database is busy.                      |
| `discovery.taste_counts`, `discovery.taste_summary`, `discovery.taste_settings` | Learned preferences, and whether the user allows personalisation.       |
| `discovery.cf_models`, `discovery.user_vectors`                                 | Models written by the Python trainer.                                   |
| `discovery.experiments`, `discovery.experiment_assignments`                     | A/B tests of the ranking (feature 12).                                  |
| `discovery.recs_metrics_daily`, `discovery.fairness_reports`                    | Daily metrics and monthly fairness reports for the admin panels.        |
| `discovery.report_marks`                                                        | Daily count of reports per reporter (used to weight signals).           |

### 3.5 Safety

```mermaid
erDiagram
  feature_restrictions ||--o{ feature_restriction_reports : "restriction_id"
  reports ||..o{ warnings : "report_id (no FK)"
  bans ||..o{ appeals : "ban_id (no FK)"
  face_checks ||..o{ verification_requests : "face_check_id (no FK)"
  face_checks ||..o{ face_links : "face_check_id (no FK)"
  reports {
    uuid id PK
    uuid reporter_id
    uuid target_id
    text reason
    text status
    text priority
    timestamptz sla_due_at
  }
  bans {
    uuid id PK
    uuid user_id
    text reason
    timestamptz expires_at
    timestamptz lifted_at
  }
  face_checks {
    uuid id PK
    uuid user_id
    text status
    real liveness_confidence
    real similarity
    text template_status
  }
  verification_reviews {
    uuid id PK
    uuid user_id
    text status
    text id_image_key
    bool images_sealed
  }
```

| Table                                                                                         | What it stores                                                                                                               |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `safety.blocks`                                                                               | Who blocked whom (`blocker_id`, `blocked_id`).                                                                               |
| `safety.reports`                                                                              | Reports on users and content: reason, priority, deadline (`sla_due_at`), resolution, evidence (`photo_ids`, `message_seqs`). |
| `safety.warnings`                                                                             | Warnings sent to users and whether they read them.                                                                           |
| `safety.reporter_standing`                                                                    | Counts of wrongful reports, to limit people who misuse reporting.                                                            |
| `safety.bans`, `safety.appeals`                                                               | Bans and the appeals against them.                                                                                           |
| `safety.feature_restrictions`, `safety.feature_restriction_reports`                           | Bans from one feature only (for example Radar or Gossip).                                                                    |
| `safety.chat_flags`                                                                           | Chat messages that matched a safety rule.                                                                                    |
| `safety.face_checks`, `safety.face_links`, `safety.face_templates`, `safety.reference_photos` | Face sign-up checks, phone hand-off links, saved face ids and reference photos (feature 2).                                  |
| `safety.verification_requests`                                                                | "Please do a face check" requests started by a moderator or a report.                                                        |
| `safety.verification_reviews`                                                                 | ID card reviews (feature 3).                                                                                                 |
| `safety.photo_rejections`                                                                     | Rejected photos, used to send repeat offenders to review.                                                                    |
| `safety.grievances`                                                                           | Grievance and takedown forms (feature 30).                                                                                   |

### 3.6 Clubs

```mermaid
erDiagram
  clubs ||--o{ posts : "club_id"
  clubs ||--o{ follows : "club_id"
  clubs ||--o{ mutes : "club_id"
  clubs ||--o{ grants : "club_id"
  clubs ||--o{ access_requests : "club_id"
  access_requests ||--o{ grants : "request_id"
  clubs ||--o{ handovers : "club_id"
  clubs ||--o{ member_invites : "club_id"
  posts ||--o{ post_images : "post_id"
  posts ||--o{ post_likes : "post_id"
  posts ||--o{ post_saves : "post_id"
  posts ||--o{ interests : "post_id"
  posts ||--o{ post_edits : "post_id"
  posts ||--o{ pins : "post_id"
  clubs {
    uuid id PK
    uuid college_id
    text name
    text status
    bool official
  }
  posts {
    uuid id PK
    uuid club_id FK
    text kind
    text body
    text status
  }
  grants {
    uuid id PK
    uuid user_id
    uuid club_id FK
    text role
    timestamptz expires_at
  }
```

| Table                                                                   | What it stores                                                                                    |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `clubs.clubs`                                                           | Clubs: name, category, logo and cover keys, status, faculty adviser, follower and post counts.    |
| `clubs.access_requests`                                                 | Requests to post for a club or create a club, with sealed proof (`coordinator_enc`, `proof_key`). |
| `clubs.grants`                                                          | Who may post for a club, and until when (`role`, `expires_at`).                                   |
| `clubs.handovers`                                                       | Passing a club to a successor.                                                                    |
| `clubs.member_invites`                                                  | Invite codes for club team members (hashed).                                                      |
| `clubs.posts`, `clubs.post_images`, `clubs.post_edits`                  | Club posts, their images and edit history.                                                        |
| `clubs.post_likes`, `clubs.post_saves`, `clubs.interests`, `clubs.pins` | Likes, saves, "interested" marks and pinned posts (feature 18).                                   |
| `clubs.follows`, `clubs.mutes`                                          | Students following or muting a club.                                                              |
| `clubs.guideline_acceptances`                                           | Which version of the club guidelines a user accepted.                                             |
| `clubs.approved_images`                                                 | Moderation results for club images.                                                               |

### 3.7 Events

```mermaid
erDiagram
  categories ||--o{ events : "category"
  localities ||--o{ events : "locality_id"
  events ||--o{ joins : "event_id"
  events ||--o{ ratings : "event_id"
  hosts ||..o{ events : "host_id (no FK)"
  events {
    uuid id PK
    uuid host_id
    text title
    timestamptz starts_at
    text venue_type
    bytea address_sealed
    int capacity
    text status
  }
  joins {
    uuid event_id FK
    uuid user_id
    text status
    bool attended
  }
```

| Table                                      | What it stores                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `events.events`                            | Events: time, place, capacity, cost, audience, cover image, status. A private address is sealed (`address_sealed`). |
| `events.joins`                             | Join requests and attendance.                                                                                       |
| `events.ratings`, `events.rating_flags`    | Ratings of hosts, and "felt unsafe" flags for moderators.                                                           |
| `events.hosts`, `events.host_applications` | Approved hosts and applications (organiser documents are sealed).                                                   |
| `events.categories`, `events.localities`   | Lists admins manage.                                                                                                |
| `events.cover_images`                      | Moderation results for cover images.                                                                                |
| `events.address_access_log`                | Who saw a private address and when.                                                                                 |
| `events.settings`                          | Per-user settings, such as a sealed trusted contact.                                                                |

### 3.8 Gossip, radar, search, notifications and admin

```mermaid
erDiagram
  gossip_posts ||--o{ gossip_reactions : "post_id"
  gossip_posts ||--o{ gossip_reports : "post_id"
  gossip_nicknames ||--o{ gossip_college_nicknames : "nickname_id"
  admin_users ||--o{ admin_sessions : "admin_id"
  lawful_requests ||--o{ lawful_approvals : "request_id"
  lawful_requests ||--o{ lawful_disclosures : "request_id"
  lawful_disclosures ||--o{ lawful_packages : "disclosure_id"
```

(Mermaid cannot put a dot in an entity name, so `gossip_posts` here means `gossip.posts`, and
`admin_sessions` means `admin.sessions`.)

| Table                                                                                                  | What it stores                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gossip.posts`                                                                                         | Anonymous posts: body, a random `nickname`, moderation layer results (`layer1_ok`, `layer1b_ok`, `layer2_ok`), status, `legal_hold`. The `author_id` is kept but only shown to staff with the "reveal" action. |
| `gossip.reactions`, `gossip.reports`                                                                   | Reactions and reports.                                                                                                                                                                                         |
| `gossip.nicknames`, `gossip.college_nicknames`, `gossip.college_rules`                                 | The nickname pool and per-college rules (such as a roll-number pattern to block).                                                                                                                              |
| `gossip.blocklist_terms`, `gossip.blocklist_state`                                                     | The versioned list of banned words.                                                                                                                                                                            |
| `gossip.settings`                                                                                      | "Hide gossip from my feed".                                                                                                                                                                                    |
| `radar.settings`                                                                                       | Radar visibility per user.                                                                                                                                                                                     |
| `radar.private_zones`                                                                                  | Places a user hides from Radar, stored only as keyed hashes of map cells (`cell_hashes`).                                                                                                                      |
| `radar.campus_areas`                                                                                   | Admin-drawn campus areas (lists of map cells).                                                                                                                                                                 |
| `search.settings`                                                                                      | Whether the user can be found by search (`discoverability`).                                                                                                                                                   |
| `search.activity`                                                                                      | The shape of recent searches (no free text; `has_name` is a yes/no flag).                                                                                                                                      |
| `search.anomalies`                                                                                     | Unusual search patterns for moderators.                                                                                                                                                                        |
| `notifications.prefs`                                                                                  | Push choices and quiet hours.                                                                                                                                                                                  |
| `notifications.deliveries`                                                                             | Each notification sent, with a `dedupe_key` so it is never sent twice.                                                                                                                                         |
| `admin.admin_users`, `admin.sessions`                                                                  | Staff accounts (scrypt password hash, encrypted TOTP secret) and their sessions.                                                                                                                               |
| `admin.audit_log`                                                                                      | Every staff action.                                                                                                                                                                                            |
| `admin.lawful_requests`, `admin.lawful_approvals`, `admin.lawful_disclosures`, `admin.lawful_packages` | Police and court requests, the approvals needed and the encrypted data packages (feature 30).                                                                                                                  |

## 4. Redis: what is kept and for how long

**Redis** is a very fast store that keeps keys in memory. A **TTL** ("time to live") is how long
a key lives before Redis deletes it. Real-life example: a parking ticket valid for one hour.

Rule (ADR 0129, `docs/ops/redis.md`): every cache key must have a TTL. The test
`apps/api/test/platform/redis-ttl.test.js` fails when a new Redis write has none. A few
permanent keys are allowed on purpose (table 4.3).

The `{…}` parts are filled in at run time. Fake example: `identity:otp:3f2a…` for one email hash.

### 4.1 Rate limits

`createRateLimiter` in `apps/api/src/platform/rate-limit.js` stores every limit as
`platform:rl:<key>`. The key lives for the length of its window (`PEXPIRE … NX`). So
`identity:otp:email15m:{hash}` is really stored as `platform:rl:identity:otp:email15m:{hash}`.
The global per-request limiter of `@fastify/rate-limit` also uses Redis.

| Limit key (after `platform:rl:`)                                                                                                   | Window                                                 | Feature |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------- |
| `identity:otp:email15m:{emailHmac}`, `identity:otp:emailDay:{emailHmac}`, `identity:otp:ip:{ip}`, `identity:otp:device:{deviceId}` | 15 min, 24 h, 1 h, 1 h                                 | 1       |
| `identity:verify:ip:{ip}`                                                                                                          | 15 min (`verifyIp15m`), fails closed                   | 1, 2    |
| `identity:sms:phoneHour:{hash}`, `identity:sms:phoneDay:{hash}`, `identity:sms:user:{userId}`                                      | 1 h, 24 h, 24 h                                        | 2, 4    |
| `identity:signup:ip:{ip}`, `identity:signup:device:{hash}`, `identity:facesignup:*`                                                | see `signup-phone.js`, `verify-otp.js`                 | 2       |
| `identity:refresh:family:{familyId}`                                                                                               | see `refresh.js`                                       | 4       |
| `identity:not-me:ip:{ip}`                                                                                                          | 1 h (max 20)                                           | 4       |
| `identity:reverify:user:{userId}`                                                                                                  | 15 min (max 3)                                         | 5       |
| `identity:campus:user:{userId}`                                                                                                    | 24 h (max 5)                                           | 7       |
| `chat:messages:{userId}`                                                                                                           | 1 min                                                  | 16      |
| `chat:game:{userId}`, `chat:game:invite:{userId}`                                                                                  | 1 min                                                  | 17      |
| `safety:reports:{reporterId}`                                                                                                      | 24 h                                                   | 27      |
| `safety:appeal:ip:{ip}`                                                                                                            | 1 h (max 20)                                           | 28      |
| `safety:grievance:ip:{ip}`, `safety:grievance:email:{hash}`                                                                        | 1 h (max 10), 24 h (max 5)                             | 30      |
| `safety:facelink:ip:{ip}`                                                                                                          | 1 h (max 30)                                           | 2       |
| `gossip:post:*`, `gossip:react:*`, `gossip:report:*`, `gossip:precheck:*`, `gossip:moderation:daily`                               | see `apps/api/src/modules/gossip/application/posts.js` | 22      |
| `events:create:*`, `events:join:*`                                                                                                 | see the events module                                  | 21      |
| `radar:swipe:*`, `radar:nearby:*`, `radar:zone:*`                                                                                  | see the radar module                                   | 23      |
| `search:day:*`, `search:min:*`, `search:likes:*`                                                                                   | see the search module                                  | 24      |
| `clubs:requests:ip:{ip}`                                                                                                           | see the clubs module                                   | 19      |
| `admin:login:ip:{ip}`                                                                                                              | see the admin module                                   | 34      |

### 4.2 Caches and short-lived state

| Key                                                                                                                                 | What it holds                                                       | TTL                                                                    | Code                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `identity:otp:{emailHmac}`                                                                                                          | The **hash** of the 6-digit code and the attempt count.             | 10 min (`OTP_TTL_MS` in `apps/api/src/modules/identity/domain/otp.js`) | `apps/api/src/modules/identity/adapters/redis/otp-store.js`           |
| `identity:signup:{sha256}`                                                                                                          | A single-use sign-up ticket (face sign-up).                         | `SIGNUP_TICKET_TTL_MINUTES` (env)                                      | `apps/api/src/modules/identity/adapters/redis/signup-ticket-store.js` |
| `identity:revoked:fam:{familyId}`                                                                                                   | "This login family was signed out" marker.                          | 20 min (`REVOCATION_MARKER_TTL_SECONDS`)                               | `apps/api/src/platform/session-liveness.js`                           |
| `identity:live:{sessionId}`                                                                                                         | "This session is still valid" cache.                                | `SESSION_REVOCATION_CACHE_SECONDS`                                     | `apps/api/src/platform/session-liveness.js`                           |
| `platform:idem:{scope}:{key}`                                                                                                       | The stored result of an idempotent request.                         | 24 h (`IDEMPOTENCY_TTL_MS`)                                            | `apps/api/src/platform/idempotency.js`                                |
| flag cache                                                                                                                          | Resolved feature flags.                                             | 30 s (`FLAG_CACHE_TTL_S`)                                              | `apps/api/src/platform/flags.js`                                      |
| `profiles:card:v2:{userId}`                                                                                                         | A ready-made profile card.                                          | 1 h (`CARD_TTL_SECONDS`)                                               | `apps/api/src/modules/profiles/adapters/redis/card-cache.js`          |
| `safety:blocked:{userId}`                                                                                                           | The set of people blocked in either direction.                      | 7 days, refreshed on write                                             | `apps/api/src/modules/safety/adapters/redis/block-cache.js`           |
| `safety:vimg:{uploadId}`                                                                                                            | Details of a pending verification upload.                           | 1 h (`UPLOAD_TTL_S`)                                                   | `apps/api/src/modules/safety/application/path2.js`                    |
| `safety:idcard:{submissionId}`                                                                                                      | Details of a pending ID card submission.                            | 1 h (`SUBMISSION_TTL_S`)                                               | `apps/api/src/modules/safety/application/moderation.js`               |
| `safety:face:cap:{day}`                                                                                                             | Number of face sessions today (`FACE_DAILY_CAP`).                   | 2 days                                                                 | `path2.js`                                                            |
| `safety:facelink:claim:{hash}`                                                                                                      | One claim of a phone hand-off link.                                 | 10 min                                                                 | `path2.js`                                                            |
| `discovery:deck:{uid}`, `discovery:deckbuild:{uid}`, `discovery:deckpos:{uid}`                                                      | The user's ready deck of profile ids.                               | 24 h (`DECK.ttlSeconds`)                                               | `apps/api/src/modules/discovery/adapters/redis/deck-store.js`         |
| `discovery:served:{uid}`                                                                                                            | Who has been shown to the user (needed before a swipe is accepted). | 24 h                                                                   | `deck-store.js` → `markServed`                                        |
| `discovery:deckver:{uid}`, `discovery:minver:{uid}`                                                                                 | Deck version numbers (stale-deck check).                            | 48 h (`MIN_VERSION_TTL_SECONDS`)                                       | `deck-store.js`                                                       |
| `discovery:exposure:{day}:{uid}`                                                                                                    | How often a person was shown today (fairness).                      | 48 h                                                                   | `deck-store.js`                                                       |
| `discovery:taste:{uid}`, `discovery:tastesum:{uid}`, `discovery:tastewin:{uid}`                                                     | Learned taste counters.                                             | `RECS_TASTE_TTL_DAYS` (env) days                                       | `apps/api/src/modules/discovery/adapters/redis/taste-store.js`        |
| `discovery:sig:{viewer}:{target}:{kind}`                                                                                            | "This signal was already counted."                                  | per signal                                                             | `deck-store.js` → `firstTime`                                         |
| `matching:passes:pending:{uid}`                                                                                                     | Passes not yet written to Postgres.                                 | 1 h                                                                    | `apps/api/src/modules/matching/adapters/redis/pass-buffer.js`         |
| `chat:presence:{uid}`                                                                                                               | "Active recently".                                                  | 60 s                                                                   | `apps/api/src/modules/chat/adapters/redis/presence.js`                |
| `notifications:batch:{recipient}:{conversation}`                                                                                    | Groups several messages into one push.                              | `messageBatchSeconds`                                                  | `apps/api/src/modules/notifications/application/consumers.js`         |
| `notifications:ticket:{id}`                                                                                                         | Expo push receipt ticket.                                           | 24 h                                                                   | `apps/api/src/modules/notifications/application/push.js`              |
| `notifications:cancel:{a}:{b}`                                                                                                      | Cancels pushes after a block.                                       | 1 h                                                                    | `push.js`                                                             |
| `clubs:feed:v:{userId}`, `clubs:feed:{userId}:{version}:{key}`                                                                      | Cached feed pages.                                                  | yes (see `docs/ops/redis.md`)                                          | clubs module                                                          |
| `radar:u:{u}`, `radar:near:{u}`, `radar:cells:{u}`, `radar:cells24:{u}`, `radar:freeze:{u}`, `radar:ping:{u}`, `radar:w:{u}:{t}`, … | Live Radar state, with no exact positions (only map-cell centres).  | session + 60 s, ping interval, 1 h, 24 h, rest of the hour, one week   | `apps/api/src/modules/radar/adapters/redis/live.js`                   |
| `search:shown:{userId}`, `search:liked:{u}:{t}`                                                                                     | Who search showed the user, and likes from search.                  | 1 h (`SHOWN_TTL_S`)                                                    | `apps/api/src/modules/search/application/search.js`                   |
| `user:{userId}`, `fam:{familyId}`                                                                                                   | Socket.IO **rooms** (in the Redis adapter, not normal keys).        | while connected                                                        | `apps/api/src/platform/ws.js`                                         |

### 4.3 Permanent keys (no TTL, on purpose)

From `docs/ops/redis.md`: `discovery:taste:dirty`, `discovery:taste:off`,
`matching:passes:buffer`, `radar:geo:{cluster}`, `radar:exp:{cluster}`, `radar:clusters`, and
BullMQ's own `bull:*` keys. Each is small, or emptied by a job.

## 5. File storage

**Mismatch to know about.** On Supabase Storage the main bucket is public, so any object is
readable by someone who knows its key (`docs/infrastructure.md`). Keys use random ids, and
verification images are encrypted and kept in the private bucket.

Files are kept in S3-compatible storage (`apps/api/src/modules/media/adapters/storage/s3.js`).
There are two buckets: the public `R2_BUCKET` and the private `R2_PRIVATE_BUCKET` (ADR 0146).
Key names come from `keys` in `apps/api/src/modules/media/domain/upload.js` and from
`apps/api/src/modules/safety/application/path2.js`.

| Key pattern                                             | What                                                                                                             | Public?                     | How long                                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uploads/raw/{uploadId}`                                | The file exactly as uploaded.                                                                                    | No                          | 1 day on R2, by a bucket lifecycle rule (`docs/infrastructure.md`). On Supabase Storage there is no such rule, so abandoned uploads stay until removed by hand (same doc). The nightly `media.retentionTick` deletes finished upload **rows** older than 7 days. |
| `uploads/processed/{uploadId}_{width}.webp`             | Resized copies waiting for moderation.                                                                           | No                          | 1 day                                                                                                                                                                                                                                                            |
| `review/{uploadId}_{width}.webp`                        | Copies held for a human moderator.                                                                               | No                          | Until the decision                                                                                                                                                                                                                                               |
| `photos/{photoKey}/{photoId}_{width}.webp`              | Approved profile photos. `photoKey` is random, so a URL does not reveal who owns it.                             | Yes (through the CDN)       | Until deleted                                                                                                                                                                                                                                                    |
| `private-photos/...`                                    | Photos hidden by profile privacy (feature 11), served by 5-minute signed URLs (`PRIVATE_URL_TTL_SECONDS = 300`). | No                          | Until deleted                                                                                                                                                                                                                                                    |
| `posts/…`, `clubs/…`, `events/…`                        | Approved club post images, club logos and covers, event covers.                                                  | Yes                         | Until deleted                                                                                                                                                                                                                                                    |
| `verification/ref/{id}`                                 | Face sign-up reference photo.                                                                                    | No (private bucket, sealed) | See feature 2                                                                                                                                                                                                                                                    |
| `verification/frames/{faceCheckId}/{id}.enc`            | The best frame of a liveness check.                                                                              | No (sealed)                 | See feature 2                                                                                                                                                                                                                                                    |
| `verification/{submissionId}/id`, `/id-back`, `/selfie` | Student ID card images.                                                                                          | No (sealed)                 | See feature 3                                                                                                                                                                                                                                                    |
| `verification/club-proof/{…}`                           | Proof for a club access request.                                                                                 | No (sealed)                 | `purge_evidence_after`                                                                                                                                                                                                                                           |
| `verification/event-organiser/{id}.enc`                 | Event organiser documents.                                                                                       | No (sealed)                 | `purge_document_after`                                                                                                                                                                                                                                           |

## 6. What is hashed or encrypted, and why

**Hashing** turns data into a fixed fingerprint that cannot be turned back. It is used when the
server only needs to check "is this the same?". **HMAC** is a hash mixed with a secret key, so
nobody without the key can test guesses. **Encryption** scrambles data so it can be turned back,
but only with the key. It is used when the server must read the data again later.

| Data                                                                                                                       | Method                                                                  | Where                                                                                | Why                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Email address                                                                                                              | HMAC-SHA-256 with `EMAIL_HMAC_SECRET` (`hmacEmail`)                     | `identity.users.email_hmac`, banned and deleted lists                                | Find an account by email without storing the email in plain text.                                        |
| Email address (readable copy)                                                                                              | AES-256-GCM (`pii.seal`)                                                | `identity.users.email_enc`                                                           | Send login alerts and notices. Each decryption is logged in `platform.pii_access_log`.                   |
| Phone number                                                                                                               | HMAC with `PHONE_HMAC_SECRET` (`hmacPhone`); sealed copy in `phone_enc` | `identity.users`                                                                     | Same reason as email.                                                                                    |
| One-time codes                                                                                                             | SHA-256 based hash (`crypto.hashCode(emailHmac, code)`)                 | Redis `identity:otp:*`                                                               | A leaked Redis does not reveal valid codes.                                                              |
| Refresh tokens, appeal tokens, "not me" tokens, face links                                                                 | SHA-256 (`hashToken`)                                                   | `auth_sessions.token_hash`, `appeal_tokens`, `security_actions`, `safety.face_links` | A stolen database cannot be used to sign in.                                                             |
| Invite codes, club invite codes                                                                                            | Hash                                                                    | `identity.invite_codes.code_hash`, `clubs.member_invites.code_hash`                  | Same.                                                                                                    |
| Device install id                                                                                                          | HMAC (`install:{userId}:{installId}`)                                   | `identity.devices.install_hash`                                                      | Recognise a device without storing its id.                                                               |
| Admin passwords                                                                                                            | scrypt (N = 2^15, r = 8, p = 1)                                         | `admin.admin_users.password_hash`                                                    | Slow on purpose, so guessing is expensive (`apps/api/src/modules/admin/adapters/crypto/node-crypto.js`). |
| Admin TOTP secret                                                                                                          | Encrypted                                                               | `admin.admin_users.totp_secret_enc`                                                  | Needed to check the 6-digit MFA code.                                                                    |
| Verification images (reference photo, ID card, liveness frame)                                                             | AES-256-GCM, bound to owner and purpose (AAD)                           | Private bucket                                                                       | Most sensitive data. A copied file will not decrypt for another row.                                     |
| Grievance contact, club coordinator, event organiser and trusted contact details, private event addresses, lawful packages | Sealed (encrypted)                                                      | `*_enc`, `*_sealed` columns                                                          | Only read for one stated purpose.                                                                        |
| Radar private zones                                                                                                        | Keyed hashes of map cells                                               | `radar.private_zones.cell_hashes`                                                    | The server can say "this cell is private" without knowing where your home is.                            |

The encryption code is `createPiiCrypto` in `apps/api/src/platform/pii-crypto.js`. Allowed
decryption purposes are listed in `PII_PURPOSES` (for example `login_alert`,
`verification_review`, `lawful_request`). Any other purpose is refused.

Next: [features/01-sign-up-college-email.md](features/01-sign-up-college-email.md).
