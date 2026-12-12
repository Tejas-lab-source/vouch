# Vouch — Recommendation System: Roadmap & System Design

Dec 5, 2026 · @Master

## The idea in one page

Vouch will show each student the people they are most likely to match **and** talk to, using three things: what they tell us in their profile, who they swipe right and left on, and who swipes right on them. It is built in six small phases (R1–R6) on top of the discovery engine that already exists, so nothing is thrown away.

Think of building a deck like a shop assistant picking clothes for you:

1. **Hard filters (the rules).** Remove everyone who must never be shown: wrong gender preference, outside your age range, blocked, banned, already swiped, or a relationship style you said is a dealbreaker. This exists today and gets a few new rules.
2. **Scoring (the first guess).** Give every remaining person a score from what both profiles say: same intent (long-term vs casual), shared interests, compatible lifestyle, how active they are, how complete their profile is. Today's scorers (recency, completeness, new user, exposure cap) stay, and new ones are added.
3. **Learning (getting better over time).** Watch what you actually do. If you keep liking people who love music and hiking, the deck shows more of them. Later, "people with taste like yours also liked…" adds suggestions you would not get from the profile alone.

Two rules make it a **dating** recommender and not a shopping one:

- **It must work both ways.** A great suggestion is someone you will like who will also like you back. Showing everyone the same few popular people creates zero matches for them and zero for you.
- **Everyone gets seen.** No one gets buried. New users get a fair start, and very popular profiles are capped per day so others get a chance.

The honest limit: real learning needs lots of swipes. With one campus in beta, the rules and scoring (R1–R3) do most of the work for the first months; learning (R4) starts helping after a few weeks of real use, and "people like you" (R5) only makes sense at several thousand active users.

It is built to grow. All ranking happens in the background, so opening the deck stays under 100 ms whether Vouch has 2,000 students or 100,000. Each swipe adds one Redis increment and nothing to the swipe's own response time, and every part has a fallback that keeps decks loading if something fails. The numbers are in "Scale, latency and reliability".

## Profile v2: what we ask at sign-up

Sign-up onboarding grows from today's few fields to a short, friendly setup of about 8 screens, and every answer can be changed later in Profile → Edit. The rule for every question: **if we can't use it to recommend people or to help someone decide, we don't ask it.** Answers are picked from fixed lists wherever possible, because a computer can compare "Hiking" with "Hiking" but not "i like going on treks lol" with "trekking".

| Field                                                                                                                                               | Required?                               | Shown on the card?           | Used for                                               | Already exists?                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| Photos: at least 2 (a main photo + 1 more), up to 6                                                                                                 | Yes, 2 minimum                          | Yes                          | Deciding; completeness score                           | Yes (2-photo minimum already enforced)                        |
| Name, age (from date of birth)                                                                                                                      | Yes                                     | Yes                          | Age filter                                             | Yes                                                           |
| Gender, who you want to see, age range                                                                                                              | Yes                                     | Gender only                  | Hard filter (both ways)                                | Yes                                                           |
| **Looking for**: long-term relationship, short-term, still figuring it out, new friends                                                             | Yes                                     | Yes                          | Scoring; optional dealbreaker                          | New                                                           |
| **Relationship style**: monogamy, ethical non-monogamy / open, polyamory, relationship anarchy, something casual (FWB), not sure, prefer not to say | Optional                                | Only if you choose           | Hard filter if you mark it a dealbreaker, else scoring | New                                                           |
| Bio (30–500 characters)                                                                                                                             | Yes                                     | Yes                          | Deciding; safety text checks                           | Yes (minimum is new)                                          |
| Prompts: answer 1–3 from about 30 ("My perfect Sunday…", "Green flag I look for…")                                                                  | 1 required                              | Yes                          | Deciding; conversation starters                        | New (uses the empty "profile sections" slot built in Phase 6) |
| **Interests**: pick 3–10 from about 100 tags in groups (music, sports, food, travel, gaming, arts, tech, causes)                                    | 3 required                              | Yes, shared ones highlighted | Scoring; learning                                      | New                                                           |
| Course / branch, graduation year                                                                                                                    | Year required (exists), course optional | Yes                          | Light scoring                                          | Year exists                                                   |
| Lifestyle: drinking, smoking, workout, diet (veg, eggetarian, non-veg, vegan)                                                                       | Optional                                | If answered                  | Scoring; optional dealbreaker                          | New                                                           |
| Languages spoken, home state, height                                                                                                                | Optional                                | If answered                  | Light scoring                                          | New                                                           |
| **Dealbreakers**: mark up to 3 of looking for / relationship style / smoking / diet as "must match"                                                 | Optional                                | No                           | Turns a field into a hard filter                       | New                                                           |

Things we deliberately **do not ask**: caste, religion, income, body type, or anything that ranks people by looks or background. Leaving them out keeps sensitive data low under the DPDP Act and stops the app from becoming a sorting machine. Religion can be reconsidered later as an optional, filter-only field if students ask for it.

**Relationship style needs care.** It is optional, it has "prefer not to say", and each student picks one of three visibility settings: show it on my profile, use it only for matching, or don't use it at all. The wording stays respectful and non-sexual ("something casual", not explicit terms), and the profile text checks still apply.

**Editing later.** Every field is editable at any time. Each save fires `profile.updated.v1`. Until Phase 24 only six fields (gender, interested in, age range, status, photos, only my college) rebuilt the deck; the rest waited for the next refill or the 24-hour expiry. Since Phase 24 (ADR 0120) "looking for", dealbreakers and the discovery and college settings rebuild it at once, and interests, lifestyle, languages and relationship style rebuild it after a short coalescing delay (30 s), so a burst of edits causes one rebuild.

**Existing accounts.** Vouch has no production users yet, so the new required fields join the rules for an active profile for everyone. Any existing test or seed account that lacks them moves to pending and sees a short "Complete your profile" screen asking only for what's missing (looking for, a 30+ character bio, 3 interests, one prompt), not the whole onboarding again. Onboarding progress moves from the device to the server, so a student can finish on another device.

## What we track from swipes and activity

Every card a student sees and what they do with it becomes one small row in an interaction log; likes and passes are already stored by matching, and "which cards were shown" is already sent as `deck.served.v1`. What's new is recording the few extra signals below and giving each one a strength, because a right swipe and a two-week conversation are not the same thing.

| Signal                                         | What it tells us    | Strength                                  | Where it comes from                           |
| ---------------------------------------------- | ------------------- | ----------------------------------------- | --------------------------------------------- |
| Card shown (impression)                        | You saw this person | Neutral (needed to count everything else) | Exists: `deck.served.v1`                      |
| Opened the full profile / looked at 3+ photos  | You were curious    | Weak +                                    | New, sent by the app                          |
| Right swipe (like)                             | You're interested   | +                                         | Exists: matching likes                        |
| Left swipe (pass)                              | Not now             | Weak − (people pass for many reasons)     | Exists: matching passes                       |
| Match                                          | Interest both ways  | ++                                        | Exists: `match.created.v1`                    |
| Conversation: both sent messages, 10+ messages | It actually worked  | +++ (the real goal)                       | New counter in chat (counts only, never text) |
| Unmatch within a day, block                    | It went badly       | −−                                        | Exists: unmatch and block events              |
| Report                                         | Unsafe or fake      | Removes them, never "learned" as taste    | Exists: safety                                |

The app sends time on a card only as a rough bucket (under 2 s, 2–10 s, over 10 s), never exact timings.

**What we never track:** message text, location or GPS, phone contacts, anything outside the Vouch app, screenshots, or face features from photos. Chat contributes only counts ("20 messages, both sides"), never words.

**How long we keep it:** raw interaction rows for 180 days. After that they are folded into each student's taste summary (see the next section) and the raw rows are deleted. Deleting an account deletes the rows and the summary.

## How a deck is built

A deck is a ranked list of up to 50 people, built in the background by the existing deck worker and kept in Redis; the app takes 10 at a time. The steps below keep today's pipeline (candidates → filters → scorers → ranker) and add new filters and scorers to it.

### Step 1 — Candidates (exists)

One SQL query picks up to 500 active people in your campus cluster who match your gender and age preferences both ways, that you haven't swiped, and who aren't blocked or banned.

### Step 2 — Hard filters (exists, plus two new ones)

Today's filters stay: not yourself, not swiped, not blocked, not banned, mutual preferences, "only my college". New:

- **Dealbreakers, both ways.** If you marked "looking for" as a must-match, only people with the same answer stay. If _they_ marked it, you must fit theirs too.
- **Relationship-style compatibility.** If either person made relationship style a dealbreaker, monogamous and non-monogamous profiles never meet. If neither did, it only affects the score.

### Step 3 — Profile score (new scorers)

Each new scorer gives a number from 0 to 1:

- **Intent match:** same answer = 1; close answers (short-term and "figuring it out") = 0.5; far apart (long-term and new friends) = 0.
- **Shared interests:** the share of tags you have in common:

```latex
\text{interests}(A,B) = \frac{|A \cap B|}{|A \cup B|}
```

Example: you pick music, hiking, coding, chai; they pick music, hiking, cricket. Shared = 2, all different tags = 5, score = 0.4.

- **Lifestyle fit:** of the lifestyle questions both of you answered, the share that match.

Today's scorers keep running beside them: recency (active lately), completeness (full profile, 2+ photos), new user (a fair start for the first 7 days).

### Step 4 — Learning your taste (new, phase R4)

For every profile feature (each interest tag, each "looking for" answer, each lifestyle answer, course), the system keeps two counts per student: how many people with that feature you were shown, and how many you liked. Your taste for that feature is how much more (or less) you like it than your usual like rate:

```latex
\text{taste}(f) = \frac{\text{likes}_f + 1}{\text{shown}_f + 2} - \text{your overall like rate}
```

The +1 and +2 keep the number sensible when counts are tiny, so one lucky swipe doesn't swing your whole deck. A candidate's **taste score** is the average of your taste values over their features.

Example: you like 30% of everyone you're shown, but 60% of people tagged "music". Your taste for music is about +0.3, so music lovers move up your deck. If you pass on most smokers, they slowly move down. All of this updates within seconds of each swipe.

### Step 5 — Will they like you back? (new, phase R4)

The same taste numbers work in the other direction: apply _their_ taste to _your_ features. The final relevance multiplies the two chances, so a person you'd love but who would almost surely pass on you ranks below a slightly lower pick who is likely to like you back:

```latex
\text{relevance} = \sqrt{P(\text{you like them}) \times P(\text{they like you})}
```

This is the single most important idea in a dating recommender: it creates matches instead of one-sided likes.

The research backs this up: RECON, the first reciprocal recommender built for online dating, beat one-sided recommenders in offline tests on a real Australian dating site, and also helped new users who had little history. Every serious dating recommender since has used some form of it.

### Step 6 — Fairness and surprise (exists, extended)

- **Exposure cap (exists):** anyone already shown 300 times today ranks lower, so popular profiles don't take every slot.
- **Congestion control (new):** a person with a long queue of unanswered likes (configurable, e.g. more than 30 waiting) is shown less until they catch up. Research on two-sided apps shows that ranking purely by predicted match chance piles attention onto a few responsive people, which creates fewer matches overall; Hinge tackles the same problem by pausing new likes for people with too many unanswered conversations.
- **Selectivity weighting (new):** in learning, a like from someone who likes almost everyone counts less than a like from someone choosy, so mass right-swiping can't distort anyone's taste data or anyone's reciprocity estimate.
- **New-user boost (exists):** at most 3 new people in your first 10 cards.
- **Variety (exists, extended):** no two cards in a row from the same college when others fit; new: no more than 3 in a row with the same top interest.
- **Exploration (new):** about 1 card in 5 is a good-enough person picked outside your learned taste, so the system keeps learning and you don't get stuck in a bubble. Each card's position is also logged, and the exploration cards give the learning step fair data that isn't skewed by what was shown first.
- **No hidden desirability score.** Tinder publicly dropped its Elo-style "desirability" ranking in 2019; Vouch never builds one. Reciprocity uses _taste_ (who likes whom), not a single popularity number per person.

### Step 7 — Final ranking (exists)

The existing ranker adds everything up with weights from config, so weights can be tuned without code changes:

```latex
\text{score} = \text{exposure gate} \times \left(\text{base} + \sum_i w_i \cdot s_i\right)
```

### Later — "People like you also liked" (phase R5)

When there is enough data (several thousand active students and a few hundred thousand swipes), a nightly job finds students who liked the same people as you and suggests people they liked that you haven't seen. Technically this is collaborative filtering (matrix factorisation on likes and matches), trained offline and added as one more scorer. Before that point it would only learn noise, so it waits.

Tinder's published version of this idea, TinVec, turns swipes into vectors so that people who swipe right on similar profiles sit close together, and suggestions flow between them. Vouch's R5 is the same idea at a much smaller scale.

**An optional later feature: a daily "top pick".** Hinge's Most Compatible runs the Gale–Shapley stable-matching algorithm on predicted mutual interest and shows two people to each other at the same time, once a day. Vouch could run it nightly per campus cluster on the reciprocal scores from R4/R5 and show each student one "top pick" that also sees them back. It needs no new data, only a nightly job, so it fits after R5.

**Never used for ranking:** a hidden "attractiveness" or desirability score, anything computed from faces or photos, caste, religion, or skin tone.

## System design

The recommender is not a new app or a separate AI service: it is the existing **discovery** module, extended with two small stores and a few new pipeline steps, inside the same modular monolith. Only R5 adds a separate piece (a nightly Python job), and only when the data justifies it.

&#91;embedded content: recommendation architecture · existing modules plus 2 new stores\]

Swipes, message counts and profile edits flow in as events through the existing outbox; discovery turns them into a live taste summary, and the deck worker reads it every time it builds a deck.

### Who owns what

| Module              | What changes                                                                                                                                        | New data                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| profiles            | Profile v2 fields; 3 new section types (prompts, interests, lifestyle); 2-photo minimum; the published candidates view gains each person's features | Columns for looking for, relationship style + visibility, dealbreakers; section rows                              |
| matching            | Nothing new; its existing like, pass, match and unmatch events are consumed                                                                         | None                                                                                                              |
| chat                | Emits a small event when a conversation passes milestones (first reply, 10 messages); counts only                                                   | None                                                                                                              |
| discovery           | Gets its own database schema for the first time; new consumers, filters and scorers; "why this person" reasons; reset and on/off controls           | Interaction log; taste counters (Redis, snapshotted to Postgres every 5 minutes); later, R5's per-student numbers |
| apps (web + mobile) | New onboarding and edit screens; "Complete your profile"; "Why am I seeing this?"; a "profile opened" event                                         | None                                                                                                              |

### How the pieces work

- **Taste summary = counters per student**, kept as shown and liked counts per feature in Redis and snapshotted to Postgres every 5 minutes (see "Scale, latency and reliability"). A swipe costs one Redis increment.
- **Deck builds stay in the background.** Today the deck worker reads up to 500 candidates in one query; it will also read their compact taste summaries in one batched Redis read (for "will they like you back"). Nothing is computed while the student waits: the app still just pops 10 ready cards from Redis.
- **Rebuilds stay cheap.** Swipes don't rebuild the deck one by one; the existing rule (refill when fewer than 20 cards remain) picks up the new taste on the next build. Profile edits still trigger an immediate rebuild, as today.
- **Weights live in config** (the existing `DISCOVERY_*` settings), and every new scorer can be switched off by a feature flag, which is how A/B tests run.
- **R5 later:** a small Python job on a Render cron reads likes and matches once a night, learns 32 numbers per student, and writes them back to discovery; one more scorer compares them. No vector database is needed: 500 candidates per deck is small enough to compare in code.

## Scale, latency and reliability

The design handles 100,000 students on the current stack with a few planned upgrades, and at beta size (about 2,000 students) it adds almost no load. The numbers below are estimates from stated assumptions; Phase 17 must confirm them with k6 load tests before R4 is switched on.

**Assumptions:** 40% of students open the app on a given day and make about 60 swipes each; the busiest hour carries 15% of a day's swipes; short bursts reach 5× the busiest-hour average. A deck of 50 is rebuilt about every 30 swipes, so about 3 builds per active student per day.

### Load at each size

|                                                       | Beta (2,000 students) | Many campuses (20,000) | National (100,000) |
| ----------------------------------------------------- | --------------------- | ---------------------- | ------------------ |
| Active students a day                                 | 800                   | 8,000                  | 40,000             |
| Swipes a day                                          | 48,000                | 480,000                | 2.4 million        |
| Swipes per second, busiest hour (bursts)              | 2 (10)                | 20 (100)               | 100 (500)          |
| Deck builds per second, busiest hour                  | 0.1                   | 1                      | 5                  |
| Taste counters in Redis (about 5 KB a student)        | \~10 MB               | \~100 MB               | \~500 MB           |
| Interaction log kept 180 days (about 100 bytes a row) | \~1 GB                | \~11 GB                | \~55 GB            |

### Latency targets

| Step                           | Runs                    | Target (p95)                                 | Why it's fast                                                     |
| ------------------------------ | ----------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| Open the deck (`GET /v1/deck`) | While the student waits | Under 100 ms (45 ms measured in Phase 14)    | Pops ready-made cards from Redis; no ranking happens here         |
| Swipe                          | While the student waits | No change from today                         | The taste update runs afterwards, from the event, so it adds 0 ms |
| Taste update after a swipe     | Background              | Under 5 s                                    | Outbox consumer → one Redis command                               |
| Deck build                     | Background              | Under 300 ms at 20,000; under 1 s at 100,000 | One candidate query, one batched Redis read, scoring in memory    |
| First deck for a new student   | Background              | Ready before onboarding ends                 | The build starts when onboarding completes, not at first open     |

### Design choices that keep it fast

- **Taste counters live in Redis, not in Postgres JSON.** Postgres rewrites a whole JSONB value on every update and those updates can't use its cheap in-place (HOT) path, so a counter-per-swipe design in JSONB would cause heavy write load. Instead, each swipe is one batched Redis increment (microseconds).
- **A 5-minute snapshot keeps the counters safe.** A job copies changed counters into a narrow Postgres table (student, feature, shown, liked) with no index on the counter columns, so its updates stay on the cheap path. Today's Redis runs with persistence off (ADR 0028), so this snapshot is what makes the taste data durable: after a Redis restart the counters reload from Postgres, losing at most 5 minutes of learning and nothing visible to students.
- **A compact taste summary for "will they like you back".** Each snapshot also writes a short summary per student (their \~32 strongest feature weights, about 200 bytes). A deck build reads 500 of these (\~100 KB) instead of 500 full counter sets (\~2.5 MB).
- **The interaction log is split by month.** Deleting old data becomes dropping one monthly partition, which is far faster than a bulk delete and leaves no clean-up work. The log stores only signals not already kept elsewhere: likes and passes stay in matching.
- **Rebuilds are spread out.** Deck expiry times get a random offset so 24-hour expiries don't all land at once, and the build queue serves new students and empty decks before routine refills.

### What changes as Vouch grows

- **Up to 20,000 students:** nothing beyond the above. Counters (\~100 MB) fit in the current Redis plan; check headroom on the dashboard.
- **20,000 to 100,000:**
  - a larger Redis plan (1 GB or more) for the counters
  - "already swiped" checked against a per-student Redis set instead of a growing SQL anti-join
  - candidate pools precomputed per cluster, gender and age band every few minutes
  - deck builds read from a Postgres read replica (`DATABASE_REPLICA_URL` is already supported)
  - log partitions older than 30 days exported to R2 as files for R5 training, keeping the database small
- **Beyond 100,000:** finding candidates by taste similarity (an approximate nearest-neighbour index such as pgvector) and a separate deck-builder service. That is a later redesign, outside this roadmap.

### When something breaks

| Failure                       | What students see                | What the system does                                                                                              |
| ----------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Redis unavailable             | A deck that loads a moment later | Serves a "cold deck": a fair, profile-ranked list per cluster, cached in the API, with all safety filters applied |
| Taste counters lost           | Nothing                          | Reload from the 5-minute Postgres snapshot                                                                        |
| Deck worker slow or backed up | A slightly older deck            | The existing deck (24-hour expiry) keeps serving; new students go first in the queue                              |
| Event consumer behind         | Nothing                          | Taste is a little stale and catches up from the outbox                                                            |
| Bad weights or a scorer bug   | Odd decks                        | A feature-flag kill switch returns to the last good weights, no deploy                                            |
| A scorer errors or times out  | Nothing                          | The ranking skips that scorer (fails open); safety filters still fail closed, as today                            |

## Privacy, safety and law

Personalising a deck from someone's swipes is "profiling" under India's DPDP Act, so it needs a clear notice, a stated purpose and user controls; relationship style also touches on sexuality, so it gets extra care. None of this needs a lawyer to block the build, but the notice text goes to the lawyer with the rest.

- **Notice and consent.** The privacy notice gets a new version describing the new profile fields, the interaction log, how the deck is personalised, and the 180-day retention. Students accept it at their next sign-in, as with earlier versions.
- **Optional means optional.** Relationship style, lifestyle, languages, home state and height can be skipped with no ranking penalty beyond the small completeness score. "Prefer not to say" is never treated as an answer to match on.
- **Who sees what.** Other students see only what's on the card. Relationship style follows the student's own visibility choice. Taste numbers, interaction logs and scores are never shown to other students or to moderators.
- **Student controls (in Settings → Privacy):**
  - "Why am I seeing this person?" on any card: a short plain reason ("you both like music and hiking", "new on Vouch").
  - "Reset my recommendations": clears the taste summary and starts fresh.
  - "Personalise my deck" on/off: off means filters and profile scores only, no learning from swipes.
  - Download my data includes the profile fields and the taste summary.
- **What we refuse to build:** attractiveness or desirability scores, anything computed from faces or photos, sorting by caste, religion or skin tone, selling or sharing recommendation data, and using a report as a "taste" signal.
- **Safety stays on top.** Reports, bans, blocks, hidden profiles and the 2-hour takedown rules always beat the recommender. A profile hidden by safety never appears, whatever its score.
- **Lawful requests.** The lawful-request export gains the new profile fields. Taste numbers are derived data and are not exported unless the lawyer says they must be.

## How we know it works

The one number that matters is **good conversations per active student per week**: a match where both people sent messages and the chat reached 10+ messages. Likes alone can rise while students feel worse, so every change is judged on this number plus the guardrails below.

| Metric                                                | What it tells us                         | We want it to              |
| ----------------------------------------------------- | ---------------------------------------- | -------------------------- |
| Good conversations per active student per week        | The recommender creates real connections | Go up (main goal)          |
| Match rate: matches per 100 likes                     | Suggestions are two-way                  | Go up                      |
| Share of active students with at least 1 match a week | Nobody is left out                       | Go up                      |
| Share of all likes that go to the top 10% of profiles | Attention isn't hoarded by a few         | Stay low                   |
| Day-7 and day-30 return rate                          | Students come back                       | Go up                      |
| Reports and blocks per 1,000 cards shown              | Recommendations stay safe                | Never rise                 |
| Deck build time and errors                            | The system is healthy                    | Stay inside today's limits |

**Testing changes fairly (A/B tests).** The feature-flag system already in Vouch splits students into two groups by a stable hash of their id: group A keeps the current ranking, group B gets the change. After about two weeks, compare the main number and the guardrails. If B wins without hurting a guardrail, it becomes the default; if not, switch it off with a flag change, no deploy. With one campus, only big changes will show clear results, so test one thing at a time.

**Dashboards.** A new "Recommendations" Grafana board shows the table above daily, plus the deck build time that discovery already reports.

**Testing before launch (for R5).** A collaborative-filtering model is first scored on past data: hide each student's latest likes, ask the model to rank them, and check whether they land near the top. Only a model that beats the R4 rules offline goes into an A/B test.

## What was built (Phase 17)

Phase 17 built R3, R4, R5 and R6 together (R1 and R2 were Phase 16). Where this design and the build differ, this section is what exists. Details: `docs/phases/PHASE-17-REPORT.md`, ADRs 0058–0062, `docs/runbooks/recommendations.md`.

- **Processes.** The public API runs as `ROLE=serve` (HTTP and sockets); a separate `vouch-worker` (`ROLE=worker`) builds decks, consumes events and runs jobs, so deck builds no longer take the API's core. First decks and empty decks go first (priority 1), refills last (5). When Redis is down or a deck is missing, the read path answers from a cold deck (per cluster, ranked by profile scores, all safety filters applied, cached 60 s).
- **R3 (on).** Dealbreaker filters, intent, interest, lifestyle, language and style scorers, congestion control, variety, one exploration slot in five, and "Why this person?" (reasons only from fields both people can see). Kill switch `recs.ranking.v1`.
- **R4 (built, off).** Redis taste counters (selectivity-weighted), a 5-minute snapshot to Postgres, taste and reciprocity scorers, relevance = √(P(you like) × P(they like back)), used only when both people have at least 30 swipes. Students control it: "Personalise my deck" and "Reset my recommendations". Flag `recs.learning`.
- **R5 (built, off).** The nightly trainer is a Python ALS job (`apps/recs-trainer`) that reads **two published views straight from Postgres** (not log partitions exported to R2: the volume does not need it) through its own read-only role, and writes 32-number vectors (what the student likes, and how others like them, about 260 bytes each). A model is used only if the data is big enough (3,000 students, 200,000 swipes), it beats R4 offline by the configured lift, and it is at most 8 days old. Flag `recs.cf`.
- **R6 (on).** One ranking experiment at a time (admin panel), daily metrics per variant, a monthly fairness report, the Recommendations dashboard.
- **Privacy.** Notice `2026-12-draft-4` (for lawyer review); the data export has the taste summary in plain words; account deletion clears counters, summaries, vectors, assignments; lawful requests never get derived taste data; students who turn personalising off are never learned from or trained on.
- **Measured at the 20,000-student rate** (20 swipes a second, a burst of 100, all of R3, R4 and cf on against off): deck p95 21–27 ms, build p95 ≤ 300 ms, taste lag under 4 s, no outbox lag, no errors, **about 3 KB of Redis per student**. The data in that run was synthetic: it measures cost, not quality.

## The roadmap

Build R1 and R2 **before** the beta launch, because profile answers and swipe history can only be collected from the day students arrive; data you didn't record can't be recovered later. R3 ships at launch, R4 switches on after a few weeks of real swipes, and R5 waits until there are enough students for it to learn anything.

1. **R1 — Profile v2 (before launch).**
   - What: the new onboarding screens and fields from "Profile v2"; the 2-photo minimum; prompts, interests and lifestyle as new profile section types; dealbreakers; the relationship-style visibility setting; the "Complete your profile" screen for existing accounts; editing everything in Profile → Edit; the new privacy notice version.
   - Why: every later phase needs this data, and it makes cards better for students on its own.
   - Done when: onboarding can't finish without 2 photos, "looking for", a 30+ character bio, 3 interests and 1 prompt; every field is editable on web and mobile; an edit that affects matching rebuilds the deck (corrected in Phase 24, ADR 0120); contracts stay additive.
2. **R2 — Interaction tracking (before launch).**
   - What: the interaction log with the signals in "What we track"; a "profile opened" event from the apps; message counts (never text) from chat; 180-day retention by dropping monthly partitions.
   - Why: R4 and R5 learn only from this log.
   - Done when: every signal is recorded with a test; a test proves no message text is stored; deletion and retention erase the rows; a load test at the 20,000-student rate (20 swipes a second, bursts of 100) shows no slowdown on swipes.
3. **R3 — Ranking v1: profile-based (at launch).**
   - What: dealbreaker and relationship-style filters; intent, interests and lifestyle scorers; the exploration slot and the new variety rule; "Why am I seeing this person?"; the congestion and selectivity rules; the first deck built when onboarding completes; the cold-deck fallback for when Redis is down; the Recommendations dashboard.
   - Why: gives good decks from day one, before there is any swipe history.
   - Done when: the new scorers run inside the existing pipeline with weights in config, the deck still builds within today's time limits, and an A/B flag can switch the new scorers off.
4. **R4 — Learning from swipes (2–4 weeks after launch).**
   - What: Redis taste counters updated within seconds of each swipe, with the 5-minute Postgres snapshot and the compact summaries; the taste scorer and the "will they like you back" scorer; "Reset my recommendations" and the personalisation on/off switch.
   - Why: decks get better the more each student uses Vouch.
   - Gate: switch it on per student only after they've made about 30 swipes (configurable), so tiny counts don't steer the deck; then A/B test it for two weeks. Before switching it on, a k6 load test at the 20,000-student rate must meet every latency target in "Scale, latency and reliability".
   - Done when: the A/B test shows more good conversations, or at least no fewer, with every guardrail held.
5. **R5 — "People like you also liked" (later, when data allows).**
   - What: a nightly job (a small separate Python worker) that learns from all likes and matches and stores a short list of numbers per student; one more scorer reads it. It trains from two read-only views in Postgres (see "What was built"). The optional daily "top pick" can follow.
   - Why: finds good suggestions the profile fields can't explain.
   - Gate: several thousand active students and a few hundred thousand swipes, and the model must beat R4 on past data before any A/B test.
6. **R6 — Ongoing tuning (forever).**
   - What: one A/B test at a time, weight tuning, a monthly fairness check (is attention spreading out?), retiring scorers that don't help, and a capacity check against "What changes as Vouch grows" whenever student numbers double.

**How it was run.** Phase 16 was R1 + R2 (before launch). Phase 17 built R3, R4, R5 and R6 in one phase, with R4 and R5 switched off by flags until their gates. The remaining work is the owner's: the trainer's database login, the two Render services, and flipping the flags at their gates (report section 6).

## Sources

- Reciprocal recommenders: [RECON: a reciprocal recommender for online dating (RecSys 2010)](https://dblp.org/rec/conf/recsys/PizzatoRCKK10); [Reciprocal Recommender Systems: survey (Palomares et al.)](https://arxiv.org/pdf/2007.16120)
- Congestion in two-sided recommendations: [arXiv 2602.19689](https://arxiv.org/pdf/2602.19689); [Popularity bias in online dating platforms (CMU, 2023)](https://www.cmu.edu/tepper/news/stories/2023/november/popularity-bias-dating-apps.html)
- Industry: [Tinder TinVec (MLconf 2017)](https://mlconf.com/?p=8768); [Tinder on Elo (Tinder help centre)](https://www.help.tinder.com/hc/en-us/articles/7606685697037); [Tinder drops desirability scores (Engadget, 2019)](https://www.engadget.com/2019-03-18-tinder-dumps-desirability-scores.html); [Hinge Most Compatible (TechCrunch, 2018)](https://techcrunch.com/?p=1668547); [How dating app algorithms likely work (2026)](https://nsokolsky.substack.com/p/how-dating-app-algorithms-likely)
- Infrastructure: [No HOT updates on JSONB](https://dev.to/franckpachot/no-hot-updates-on-jsonb-13k7); [HOT updates (Adyen)](https://www.adyen.com/knowledge-hub/postgresql-hot-updates); [PostgreSQL partitioning docs](https://www.postgresql.org/docs/18/ddl-partitioning.html); [Render Key Value persistence](https://render.com/docs/key-value)
- Vouch's own measurements: Phase 14 report (deck p95 45 ms at the beta peak) and the discovery module README.
