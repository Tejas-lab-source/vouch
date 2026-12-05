# Phase 16 — Profile v2 and interaction tracking: Start Plan

Status: **approved by the owner on 2026-12-05 ("Approved: start Phase 16"); building all stages in one run.**

- Branch: `claude/lucid-rubin-foq2uj`. It is 2 commits ahead of `main` (`26f1171`): the two Windows fixes `5eaeb43` and `ef41016`. They ship with this phase's PR (Stage 0.2).
- Baseline: the status check of 2026-12-05.
- Recommendation system R1 (Profile v2) and R2 (interaction tracking). **Phase 17 (ranking, taste learning, A/B) is not in this phase. Nothing here changes deck ranking.**
- Phase 15 stays paused for the owner's account items.
- Rules: the same as Phase 15A.
  - CI green after each stage.
  - The most secure, private and simple option, recorded in ADRs from 0048.
  - Additive contracts (`contracts:diff`) and expand-only migrations. The one exception is the requirements migration (Stage 1.5), and even that only moves rows and tightens a check.
  - Never merge, force-push, rewrite history or touch production. Never ask for keys.
- **`docs/recommendations/DESIGN.md` is not in the repository yet.** This plan is written from your prompt alone. I will read the design before Stage 1 and list every difference. Where the prompt and the design differ, the prompt wins.

**No new dependencies and no new keys.** Everything reuses existing ports and packages.

## 0. Owner decisions (2026-12-05) and the design document

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Impressions are kept 60 days; every other interaction kind 180 days. The setting is `INTERACTIONS_IMPRESSION_RETENTION_DAYS` (60). Inbox rows of the high-volume event consumers are kept 7 days. Stage 4 measures the real row size and daily growth and updates the storage table.                                                                                                  |
| D2  | Hindi only for the short enums and the visibility explanations; interests, prompts and courses stay English.                                                                                                                                                                                                                                                                          |
| D3  | Diet stays a possible dealbreaker, but is compared **by group only**: vegetarian group (`vegetarian`, `eggetarian`, `vegan`, `jain`) against `non_vegetarian`. `prefer_not` never matches or excludes. Exact diet values are never a filter. Languages and home state can never be dealbreakers. The reasoning (proxy risk for religion and community) goes in ADR 0052, with a test. |
| D4  | Edits to the new fields do not rebuild decks in this phase.                                                                                                                                                                                                                                                                                                                           |
| D5  | `recs.tracking` defaults to true in code; it is OFF in production at launch until the notice is reviewed, and on in staging.                                                                                                                                                                                                                                                          |
| D6  | `docs/recommendations/DESIGN.md` is in the repository. Differences are below. The owner's prompt and this plan win over the document.                                                                                                                                                                                                                                                 |
| D7  | Catalogs approved, plus a new interest group 11 "Pets and everyday": Dogs, Cats, Plants, Thrifting (ids 1101–1104). The interest table therefore has 104 entries in 11 groups.                                                                                                                                                                                                        |

### Differences between `docs/recommendations/DESIGN.md` and this plan (none changes scope)

1. **Section types.** The design lists three new section types (prompts, interests, lifestyle). This plan keeps interests and lifestyle as typed columns (cheap to read for 500 candidates) and uses the sections extension point for prompts only.
2. **Deck rebuild on edit.** The design says an edit rebuilds the deck. Decision D4: not for the new fields in this phase (nothing in the deck reads them yet). Status, photos and the existing fields still rebuild.
3. **Dealbreaker semantics.** The design makes relationship style a hard filter in R3. This phase only stores dealbreakers; the filter is Phase 17. D3 limits diet to group comparison.
4. **Retention.** The design says all raw rows for 180 days and about 100 bytes a row. This plan keeps impressions 60 days (D1) and estimates about 190 bytes a row including indexes; Stage 4 measures it.
5. **Controls and scoring.** "Why am I seeing this?", "Reset my recommendations", "Personalise my deck", taste counters, the cold deck, congestion and exploration are R3 and R4, which are Phase 17. The notice (`2026-12-draft-3`) says the controls come in Phase 17.
6. **First deck.** `profile.onboarded.v1` queues the first deck build (the design's "ready before onboarding ends"). The ranking is unchanged.
7. **Signals.** The design lists "opened the full profile" and "3 or more photos". Both are in the plan, sent by the clients in batches and validated against the served set.

---

## 1. Migrations, contracts, events, routes, jobs, env vars and flags

### 1.1 Migrations (all expand-only unless marked)

| #   | Module    | File (new)                                               | What                                                                                                                                                                                                                                                                                                      |
| --- | --------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | profiles  | `…_profiles_v2.sql`                                      | Nullable columns on `profiles.profiles`: `looking_for`, `relationship_style`, `relationship_style_visibility`, `interests smallint[]`, `drinking`, `smoking`, `workout`, `diet`, `languages smallint[]`, `home_state`, `height_cm`, `course`, `dealbreakers text[]`. Checks listed in §1.1.1.             |
| M2  | profiles  | `…_profiles_onboarding.sql`                              | `onboarding_step smallint`, `onboarding_completed_at timestamptz`. Existing active profiles get `onboarding_completed_at = updated_at` so they are not sent back through onboarding.                                                                                                                      |
| M3  | profiles  | `…_profiles_candidates_v2.sql`                           | Replaces `profiles.candidates_v` with the same columns plus `looking_for`, `interests`, `drinking`, `smoking`, `workout`, `diet`, `languages`, `course`, `dealbreakers`, and `relationship_style` only `WHERE visibility <> 'hidden'` (NULL otherwise). Existing columns keep their order.                |
| M4  | profiles  | `…_profiles_upgrade.sql` (**the one non-additive step**) | 1. Widen the `hidden_reasons` check to allow `profile_upgrade`. 2. Move every `active` profile that lacks the new requirements to `pending`, with `profile_upgrade` in `hidden_reasons`. 3. Only then replace `profiles_active_complete` with the stricter check. Re-runnable: every step is conditional. |
| M5  | discovery | `…_discovery_schema.sql`                                 | `CREATE SCHEMA discovery`; grants to `vouch_discovery` and `vouch_views`; the partitioned table, its indexes, `interactions_held` and a default-deny on the parent. Creates the first 3 monthly partitions.                                                                                               |
| M6  | chat      | `…_chat_milestones.sql`                                  | `msgs_low smallint`, `msgs_high smallint` on `chat.conversations`, default 0, check 0–10. Counts only; never text.                                                                                                                                                                                        |

#### 1.1.1 Checks on `profiles.profiles` (M1, M4)

- `relationship_style_visibility` is required when `relationship_style` is set, and must be NULL otherwise.
- `cardinality(interests)` is 3–10 when set; `cardinality(languages)` is 0–5; `cardinality(dealbreakers)` is 0–3; `height_cm` is 130–220.
- `dealbreakers <@ {looking_for, relationship_style, smoking, diet}`.
- Distinct elements for the three arrays (an immutable helper function).
- Catalog membership (ids valid) is enforced in the use case and the contract, not in SQL, because the catalog is versioned code. The retired-id rule (§2 intro) keeps old rows valid.
- Active profiles must have `looking_for`, `bio` of 30 or more characters, 3 or more interests (`profiles_active_complete`, M4). The 1-prompt requirement is enforced in the use case, because prompts live in `profile_sections`.

### 1.2 Contracts (additive)

- **Catalogs:** `packages/contracts/src/catalogs/profile.js` (ids, groups, versions). Labels live in `packages/i18n`.
- **`updateMyProfile`:** new optional fields, strict, validated against the catalogs. `bio` becomes 30–500 when not null.
- **`OwnProfile`:** gains every new field, `missingRequirements` (a list of codes), and `onboarding { step, completedAt }`. The old `missing` stays, with the new codes added.
- **`ProfileCard`:** gains `lookingFor`, `interests`, `prompts`, `lifestyle { drinking, smoking, workout, diet }`, `languages`, `homeState`, `heightCm`, `course`. `relationshipStyle` appears only when visibility is `profile`.
- **Section:** `prompts` (`schemaVersion` 1).
- **Errors:** `PROFILE_TEXT_REJECTED` (422, link or phone number in bio or a prompt answer), `CATALOG_ID_INVALID` (422, from validation), `ONBOARDING_INCOMPLETE` (409, lists missing codes).
- **Config:** `GET /v1/config` gains `flags['recs.tracking']` and the profile limits (`bioMin`, `interestsMin/Max`, `promptsMax`).
- **Admin `LawfulScope` `activity`:** gains interaction counts (no new scope value).

### 1.3 Routes

| Route                                  | Auth | Notes                                                                                                                           |
| -------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/catalogs/profile`             | user | Versioned; `ETag` and `Cache-Control: private, max-age=3600`. Clients also cache it.                                            |
| `PATCH /v1/me/profile` (extended)      | user | Existing route, new fields.                                                                                                     |
| `PUT /v1/me/profile/sections/:type`    | user | Existing `putProfileSection`, first real use (`prompts`).                                                                       |
| `DELETE /v1/me/profile/sections/:type` | user | New if not present today; emits `profile.updated.v1`.                                                                           |
| `PUT /v1/me/onboarding/step`           | user | Saves `{ step }` (monotonic: moving back is allowed, but never past the first missing required step).                           |
| `POST /v1/me/onboarding/complete`      | user | Validates the requirements on the server, sets `onboarding_completed_at`, emits `profile.onboarded.v1`. Idempotent.             |
| `POST /v1/discovery/signals`           | user | Batch of up to 20; flag `recs.tracking`; per-user rate limit (fail closed); each signal validated by `wasServed`; Redis dedupe. |

Every new route is added to the authz matrix test.

### 1.4 Events (all additive; additive fields are optional)

| Event                                                                                   | Producer  | Payload                                                                                                                                                                          | Consumers (queue `bulk` unless noted)           |
| --------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `profile.updated.v1` (extended)                                                         | profiles  | `changed` gains `lookingFor`, `relationshipStyle`, `interests`, `lifestyle`, `languages`, `homeState`, `heightCm`, `course`, `dealbreakers`, `onboarding`. Never carries values. | discovery (existing)                            |
| `profile.onboarded.v1`                                                                  | profiles  | `{ userId, completedAt }`                                                                                                                                                        | discovery (queues the first deck build, `fast`) |
| `deck.served.v1` (extended)                                                             | discovery | adds `deckBuildId`, `positions[]` (same order as `targetIds`)                                                                                                                    | discovery (impressions)                         |
| `swipe.recorded.v1`                                                                     | matching  | `{ swiperId, targetId, direction, swipedAt }`, written in the swipe transaction                                                                                                  | discovery                                       |
| `discovery.signals.v1`                                                                  | discovery | `{ viewerId, signals[{ targetId, kind, dwell?, at }] }`, one event per accepted batch                                                                                            | discovery                                       |
| `conversation.milestone.v1`                                                             | chat      | `{ conversationId, userA, userB, milestone: both_replied \| ten_messages, at }`, once each                                                                                       | discovery                                       |
| existing `match.created.v1`, `match.unmatched.v1`, `user.blocked.v1`, `user.deleted.v1` |           |                                                                                                                                                                                  | discovery consumers added                       |

Reports are never consumed (no `report.*` event reaches discovery).

### 1.5 Jobs (queue `bulk`)

- `discovery.interactionsMaintenance`, daily: creates partitions 2 months ahead, drops expired partitions after copying out held users' rows (§4.3), purges expired impression rows (§4.4).
- `profiles.upgradeSweep`: **not needed**; the upgrade is the M4 migration.

### 1.6 Env vars

| Variable                                 | Default           | Purpose                                                                    |
| ---------------------------------------- | ----------------- | -------------------------------------------------------------------------- |
| `RECS_TRACKING_ENABLED`                  | `true`            | Default for the flag when none is stored (same pattern as `FEED_ENABLED`). |
| `INTERACTIONS_RETENTION_DAYS`            | 180               | Partition drop age.                                                        |
| `INTERACTIONS_IMPRESSION_RETENTION_DAYS` | 60                | Impression rows only (decision D1).                                        |
| `INTERACTIONS_PARTITIONS_AHEAD`          | 2                 | Months created ahead.                                                      |
| `SIGNALS_BATCH_MAX`                      | 20                | Signals per request.                                                       |
| `SIGNALS_PER_MINUTE`                     | 60                | Requests per user per minute.                                              |
| `PRIVACY_NOTICE_VERSION`                 | `2026-12-draft-3` | New default.                                                               |

### 1.7 Flags

- `recs.tracking` with a `killSwitch` rule. Off means: the signals route returns 204 and writes nothing, consumers drop the events, and the clients stop sending (read from `/v1/config`). Takes effect within the 30 s flag cache.

---

## 2. Draft catalogs (for your review)

Ids are `smallint`, **never reused**. A removed entry is marked `retired: true` and stays valid in old rows (hidden from pickers). Interests use `group × 100 + n`. Labels below are the English labels; the Hindi scope is decision D2.

### 2.1 Interests (100, 10 groups)

| Group (id)               | Interests (n = 1…10)                                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Music (1)                | Bollywood music · Indie · Hip-hop and rap · Classical · Punjabi music · Rock · Electronic and EDM · Sufi and ghazals · Playing an instrument · Singing                       |
| Sports and fitness (2)   | Cricket · Football · Badminton · Basketball · Gym · Running · Yoga · Swimming · Table tennis · Martial arts                                                                  |
| Food and drink (3)       | Street food · Biryani · Chai · Coffee · Cooking · Baking · Momos · Desserts · Trying new cafés · Spicy food                                                                  |
| Travel and outdoors (4)  | Road trips · Trekking · Backpacking · Camping · Beaches · Mountains · Exploring cities · Heritage sites · Stargazing · Photography walks                                     |
| Gaming (5)               | Mobile gaming · PC gaming · Console gaming · BGMI · Valorant · Chess · Board games · Card games · Minecraft · Esports                                                        |
| Arts and creativity (6)  | Drawing · Painting · Photography · Writing · Poetry · Dance · Theatre · Filmmaking · Fashion · Crafts and DIY                                                                |
| Tech and learning (7)    | Coding · AI and machine learning · Startups · Robotics · Open source · Reading · Podcasts · Learning languages · Science · Personal finance                                  |
| Entertainment (8)        | Bollywood films · Hollywood films · Web series · Anime · K-dramas · Stand-up comedy · Documentaries · Concerts and gigs · Memes · True crime                                 |
| Causes and community (9) | Volunteering · NGOs · Environment · Animal welfare · Mental health awareness · Gender equality · Debate and politics · Social enterprise · Education access · Blood donation |
| Campus life (10)         | Hostel life · College fests · Model UN · Debating · Hackathons · Club activities · College sports teams · Late-night study · Canteen runs · Campus walks                     |
| Pets and everyday (11)   | Dogs · Cats · Plants · Thrifting (ids 1101–1104; added by the owner, 2026-12-05)                                                                                             |

I left out betting, fantasy-money games, alcohol and nightlife as interest tags on purpose (lifestyle fields cover drinking), and anything tied to religion, caste or politics parties. "Debate and politics" is topic-level only.

### 2.2 Prompts (30, ids 1–30)

1. My perfect Sunday…
2. A green flag I look for…
3. The way to win me over…
4. I'm weirdly good at…
5. The best part of my day is…
6. My comfort food is…
7. Two truths and a lie…
8. I geek out on…
9. The last thing that made me laugh out loud…
10. A song I know every word of…
11. My ideal first date…
12. On a free weekend you'll find me…
13. I'm looking for someone who…
14. The most spontaneous thing I've done…
15. My hostel or campus survival tip…
16. A hill I will die on…
17. My go-to chai or coffee order…
18. Something I'm learning right now…
19. The best trip I've taken…
20. A movie or show I can rewatch forever…
21. My love language is…
22. A small thing that makes me happy…
23. What my friends say about me…
24. I'm competitive about…
25. A dream I'm working toward…
26. The most underrated place in my city…
27. My most useless talent…
28. I'll never say no to…
29. A book, podcast or video that changed my mind…
30. Ask me about…

### 2.3 Course and branch (26, ids 1–26)

Engineering: Computer science and IT · Electronics and communication · Electrical · Mechanical · Civil · Chemical · Biotech · Other engineering.
Sciences: Physics · Chemistry · Maths and statistics · Life sciences · Other sciences.
Commerce: Commerce and finance · CA and company secretary · Economics.
Arts: Humanities and social sciences · Psychology · Languages and literature · Journalism and media · Political science.
Other fields: Law · Medicine and health sciences (MBBS, nursing, pharmacy, allied) · Design and architecture · Management (BBA, MBA) · Other.

(8 + 5 + 3 + 5 + 5 = 26 entries.)

### 2.4 Short enums (stable ids in the contract)

- **Looking for:** `long_term`, `short_term`, `figuring_out`, `new_friends`.
- **Relationship style:** `monogamy`, `ethical_non_monogamy`, `polyamory`, `relationship_anarchy`, `something_casual`, `not_sure`, `prefer_not_to_say`.
- **Visibility:** `profile`, `matching_only`, `hidden`.
- **Lifestyle:** drinking and smoking (`never`, `sometimes`, `often`, `prefer_not`); workout (`never`, `sometimes`, `often`); diet (`vegetarian`, `eggetarian`, `non_vegetarian`, `vegan`, `jain`, `prefer_not`).
- **Languages:** English, Hindi, Bengali, Telugu, Marathi, Tamil, Urdu, Gujarati, Kannada, Odia, Malayalam, Punjabi, Assamese, Maithili, Santali, Kashmiri, Nepali, Sindhi, Konkani, Dogri, Manipuri (Meitei), Bodo, Sanskrit, Bhojpuri, Rajasthani, Haryanvi (26).
- **Home state:** the 28 states and 8 union territories, by ISO 3166-2:IN code.

Storage rule: enums are stored as text codes (readable, safe to extend); catalogs with many entries as `smallint` ids. "`prefer_not`" is stored and shown as "Prefer not to say" but is never treated as a value to match on.

---

## 3. Onboarding screens (web and mobile share the flow in `features-core`)

State is saved on the server after each step (`PUT /v1/me/onboarding/step`). The local copy is only a cache. A progress bar sits on top; optional screens have a clear **Skip**.

| #   | Step               | Wireframe (one line)                                                                                                                                | Required |
| --- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | basics             | Name field and a 3-way gender choice; Continue.                                                                                                     | yes      |
| 2   | interestedIn       | Three checkable cards (women, men, non-binary people); Continue.                                                                                    | yes      |
| 3   | ageRange           | Two sliders (min, max 18–99) with the live range label; Continue.                                                                                   | yes      |
| 4   | lookingFor         | Four large cards (long term, short term, figuring it out, new friends); pick one.                                                                   | yes      |
| 5   | photos             | 2×3 grid of slots, drag or earlier/later buttons, "first photo is your main photo"; Continue at 2 approved photos.                                  | yes      |
| 6   | bio                | Multi-line box with a live 30–500 counter and a note: no links or phone numbers.                                                                    | yes      |
| 7   | interests          | Search box above grouped chips; "3 to 10 chosen" counter; selected chips pinned on top.                                                             | yes      |
| 8   | prompts            | Up to 3 prompt cards: pick a prompt, write 10–200 characters; add, reorder, remove.                                                                 | yes (≥1) |
| 9   | lifestyle and more | A compact form: drinking, smoking, workout, diet, languages (up to 5), home state, height, course; all optional; **Skip**.                          | no       |
| 10  | relationship style | Seven choices; once chosen, a required "who can see this" choice with a one-line explanation per option; **Skip**.                                  | no       |
| 11  | dealbreakers       | Up to 3 toggles (looking for, relationship style, smoking, diet) with "this will shrink your deck"; only enabled for fields you answered; **Skip**. | no       |
| 12  | done               | "You're in" summary; the button calls `POST /v1/me/onboarding/complete`, then goes to Discover.                                                     | —        |

- **Complete your profile** (a `pending` account with the `profile_upgrade` reason): one screen listing only the missing items, each linking straight to its editor. It then calls the same complete route.
- **Edit (Profile screen):** every field editable; prompts addable, changeable and reorderable; relationship style visibility changeable or the answer removable; the card preview updates at once.
- **Cards:** looking for, interests (shared ones highlighted on the client by comparing with the viewer's own list), prompts, lifestyle icons, languages, home state, height and course when answered. Direction E components, light and dark. Onboarding pieces are `React.lazy` so the web initial JS stays under the budget.

---

## 4. Interaction log design

### 4.1 Table

`discovery.interactions` (schema `discovery`, role `vouch_discovery`; ADR 0003 pattern):

| Column          | Type                 | Notes                                                                                                                                                                          |
| --------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `viewer_id`     | uuid not null        |                                                                                                                                                                                |
| `target_id`     | uuid not null        |                                                                                                                                                                                |
| `kind`          | smallint not null    | 1 impression, 2 profile_open, 3 photos_viewed_3plus, 4 like, 5 pass, 6 match, 7 unmatch, 8 block, 9 conversation_both_replied, 10 conversation_ten_messages. Ids never reused. |
| `position`      | smallint null        | Deck position (impressions only).                                                                                                                                              |
| `dwell`         | smallint null        | Bucket: 1 under 2 s, 2 from 2 to 10 s, 3 over 10 s. No raw time.                                                                                                               |
| `deck_build_id` | uuid null            | Assigned per deck build; ties impressions to the build.                                                                                                                        |
| `created_at`    | timestamptz not null | Partition key.                                                                                                                                                                 |

- `PARTITION BY RANGE (created_at)`, one partition per month, named `interactions_yYYYYmMM`.
- Indexes on each partition: `(viewer_id, created_at)` and `(target_id)`. No unique key (rows are events, not state); consumer idempotency comes from the inbox.
- Nothing else is stored. No message text, location, IP or device id. A test checks the column list and the signals contract.

### 4.2 Row size and volume (estimates; Stage 4 replaces them with measurements)

- About **90 bytes per row** in the heap (header 24, two uuids 32, `deck_build_id` 16 on impressions, small ints and timestamp 14, padding) plus about **100 bytes** of index entries: **about 190 bytes per row, all in**.
- Assumptions per daily active student: 100 impressions (10 deck pages), 60 swipes (like or pass), 15 profile opens, 5 photo views, and about 1 match or block. That is **about 180 rows per daily active student per day**. Half of all students are active on a given day.

| Students | Daily active | Rows per day | Storage per day | At 180 days (all kinds) | At 180 days (impressions 60 d) |
| -------- | ------------ | ------------ | --------------- | ----------------------- | ------------------------------ |
| 2,000    | 1,000        | 180,000      | about 34 MB     | about 6.2 GB            | about 3.0 GB                   |
| 20,000   | 10,000       | 1.8 million  | about 340 MB    | about 61 GB             | about 30 GB                    |

- Impressions are 55% of the rows. At 20,000 students the full 180-day log does not fit a Basic-1gb disk, which is why decision D1 recommends a shorter impression retention.
- The partition-size panel in the new dashboard shows the real numbers from the first day.

### 4.3 Legal holds

Chosen: **copy out, then drop.** Before a partition is dropped, rows where the viewer or the target has an active legal hold (`identity.api.activeLegalHolds`) are copied into `discovery.interactions_held` (unpartitioned). The drop then proceeds. Held rows are deleted by the same maintenance job once the hold has ended. "The drop waits" is simpler, but one long hold would block every drop for ever. A test covers: held user's rows survive the drop, others do not, and the held rows go when the hold ends.

### 4.4 Impressions retention

A second setting, `INTERACTIONS_IMPRESSION_RETENTION_DAYS` (default 60), removes impression rows older than that with a batched delete (5,000 rows a batch, nightly). All other kinds follow the partition drop at 180 days.

### 4.5 Erasure and export

- `user.deleted.v1` consumer: deletes the user's rows as viewer **and** as target in all partitions and in the held table. Under a legal hold (`user.erasure_deferred.v1` pattern) nothing is erased until `user.deleted.v1`, as with clubs.
- User export: the viewer's own rows only, plus the Profile v2 fields. It uses the per-module export hook that matching and chat already use. A person who has been in the app for 180 days can have about 30,000 rows (a few MB of JSON).
- Lawful `activity` scope: counts per kind per month, never raw rows.

---

## 5. Outbox volume and why it is safe on the beta plan

Estimated events per daily active student per day:

| Source                                                      | Today        | After Phase 16                        |
| ----------------------------------------------------------- | ------------ | ------------------------------------- |
| `deck.served.v1` (one per 10 cards)                         | about 10     | about 10 (a little bigger: positions) |
| `swipe.recorded.v1`                                         | 0            | about 60                              |
| `discovery.signals.v1` (one per batch)                      | 0            | about 10                              |
| matches, messages, profile updates, conversation milestones | about 10     | about 12                              |
| **Total**                                                   | **about 20** | **about 92 (4.6×)**                   |

- At 20,000 students (10,000 active): about **920,000 events a day, about 11 a second on average**, against the load-test peak of 20 swipes a second with bursts of 100.
- **Relay:** claims 200 rows per batch and loops every 200 ms while busy, so about 1,000 events a second of capacity. Peak need is under 10% of that.
- **`bulk` queue:** concurrency 2, and each consumer is one small insert (impressions: one multi-row insert per page). About 5 ms each gives roughly 400 a second of capacity.
- **Storage:** outbox rows are kept 7 days. At 20,000 students that is about 6.4 million rows, about 1.9 GB, and about 1 GB of inbox rows at 30 days. At 2,000 students it is 10 times less. This is the real cost of the design; Stage 4 measures it and ADR 0054 sets a shorter inbox retention (7 days) for the high-volume events if the measurement says so. Nothing else on the beta plan changes (no new queue, no new Redis keys beyond a 24 h dedupe key per signal).
- Pass criteria in Stage 4: outbox lag under 5 s and no growth in dead letters.

---

## 6. Stages

Each stage ends with CI green, a commit and a push.

### Stage 0 — Housekeeping

1. **Dependency audit.** `pnpm.overrides` (`pnpm-workspace.yaml`): `ws >=8.23.0`, `cross-spawn >=7.1.0`, `node-forge >=1.4.4`. Proof: `pnpm audit --prod` clean, the socket tests, the chat load smoke, the Expo export and the web build. ADR 0048.
2. The two Windows fixes are already on the branch; nothing to cherry-pick. They ship with the PR.
3. **`same-college.js`:** it is registered (`discovery/adapters/wiring.js:10,83`). I will add a test that proves "only my college" end to end (setting → deck build → read-time check → card) and fix any gap it finds.

### Stage 1 — Profile v2 data

Catalogs and i18n, M1–M4, use cases and checks, the `prompts` section (register, validate, store, card via `profiles.cardFields`, edit, delete, tested end to end), text rules (links and phone numbers rejected with `PROFILE_TEXT_REJECTED`; scan-rule hits save the text and open a safety review flag through the existing `safety.contentChecks` pipeline, never silently blocking), the stricter requirements, contracts, the view, `profile.updated.v1` kinds, `GET /v1/catalogs/profile`, and seed data for all 2,000 users. ADRs 0049–0052.

Visibility tests: a hidden relationship style is never in `candidates_v`, cards, logs or admin views.

### Stage 2 — Onboarding and editing

Server onboarding state and routes, the 12 steps on web and mobile, the "complete your profile" screen, full edit screens, v2 cards, axe checks, bundle budget, `profile.onboarded.v1` consumer. ADR 0053.

### Stage 3 — Interaction tracking

M5–M6, the table, consumers, signals route and client buffer (batched every few seconds and on background), chat milestones, the kill switch, erasure, export, maintenance job, metrics (`vouch_interactions_written_total{kind}`, consumer lag, partition sizes), the "Recommendations — ingestion" dashboard, notice `2026-12-draft-3`, `docs/data-model.md`. ADRs 0054–0057.

### Stage 4 — Load and hardening

k6 extension at the 20,000-student rate (20 swipes a second, bursts of 100) with signals, impressions and swipe events on, on API 1 CPU and Postgres Basic-1gb; the comparison with tracking off (within 10%); the authz matrix; abuse tests (signals for cards never served, oversized batches, invalid catalog ids, hidden relationship style leaks, completion with missing fields, links or phone numbers in prompts); mutation-check additions (requirements, visibility rule, partition retention); a clean clone; web e2e (new onboarding → active → deck shows v2 cards → like or pass → interactions recorded); mobile typecheck and export; before and after screenshots. Then the report, the checklist (done / needs-keys / blocked, each with its test), the PR "Phase 16 — Profile v2 and interaction tracking", and `docs/PROGRESS.md`.

### ADR plan (from 0048)

0048 dependency overrides · 0049 Profile v2 columns and versioned catalogs · 0050 prompts section and profile text rules · 0051 requirements and the upgrade migration · 0052 relationship style and visibility · 0053 server-side onboarding · 0054 interaction log (partitions, retention, legal holds, outbox volume) · 0055 signals route, validation and dedupe · 0056 erasure, export and lawful scope for interactions · 0057 notice 2026-12-draft-3 and profiling.

---

## 7. Risks, recommendations and decisions needed

**Legal**

- **Relationship style and sexual-life data.** Labels like polyamory are personal data of a sensitive kind in practice, even though the DPDP Act has no separate category. Mitigation: optional, an explicit visibility choice, `hidden` never stored in the matching view, shown only with consent text. Marked for lawyer review.
- **Profiling.** The interaction log personalises the deck. The notice must say so, with the purposes, the 180-day (and 60-day) retention, and the controls that arrive in Phase 17. Consent is re-asked once.
- **Dealbreakers can become discrimination by proxy.** Diet (jain, vegetarian) and home state can stand in for religion, caste or region. Recommendation: allow diet as you specified, but record the risk in the notice and ADR 0052, and keep dealbreakers out of any user-visible explanation in Phase 17. Decision D3.
- Draft notices and the profile copy stay **marked for lawyer review**.

**Privacy**

- Reports are never taste signals (no consumer for report events; a test checks it).
- Signals carry buckets only, never raw dwell, never text, location or device ids.
- A lawful `profile` export contains the hidden relationship style (it is the person's own data and a lawful request is a legal duty). Admin screens never show it.

**Performance**

- Outbox volume up about 4.6×, and storage as in §4–5. The deck's own cost does not change: the candidate query reads the same columns; the view just gets wider.
- Onboarding grows from 4 to 12 steps. Expect more drop-off. Mitigations: server resume, skippable optional steps, a progress bar. The existing `onboarding_step_completed` analytics will show the funnel.

**UX**

- Requirements tighten for everyone (bio 30 or more, 3 interests, 1 prompt, looking for). With no production users this is safe, but any local or staging account goes to `pending` with `profile_upgrade` until completed.

**Decisions I need from you (each has a default I will use if you only say "approved")**

| #   | Question                                                                                                                                                                                                                               | Default                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| D1  | **Impression retention:** keep all kinds 180 days (about 6 GB at 2,000 students, about 61 GB at 20,000), or impressions 60 days (about 3 GB and 30 GB)?                                                                                | Impressions 60 days, everything else 180.           |
| D2  | **Hindi scope:** "English plus Hindi where safety copy already exists" — I read this as Hindi for the short enums and the visibility explanations (the sensitive copy), and English for the 100 interests, 30 prompts and courses.     | As read.                                            |
| D3  | **Dealbreakers on diet** (a possible religion proxy): keep as specified?                                                                                                                                                               | Keep, with the risk recorded.                       |
| D4  | **Deck rebuilds on new fields:** nothing in the deck depends on them yet, so edits to interests, prompts and so on do **not** rebuild decks in this phase (`status`, photos and the existing fields still do). Phase 17 adds them. OK? | Yes, no rebuild for the new fields.                 |
| D5  | **`recs.tracking` default:** on for staging and local, and `RECS_TRACKING_ENABLED=true` by default. For production, off until you turn it on after the notice is reviewed?                                                             | Default true in code; production set off at launch. |
| D6  | **`docs/recommendations/DESIGN.md`** is not in the repository. Please add it before approving, or approve and I read it first and report differences before Stage 1.                                                                   | Approve; I read it first.                           |
| D7  | The catalogs in §2: any entries to add, remove or reword?                                                                                                                                                                              | As drafted.                                         |

Nothing is built until you reply **"Approved: start Phase 16"**.
