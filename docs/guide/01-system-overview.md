# 01 · The big picture

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page explains how Vouch fits together. Read it before the feature pages.

## 1. What Vouch is and who uses it

Vouch is a **dating and social app for college students in India**. Every member must prove
that they are a real student, so people know who they are talking to. The name comes from this
idea: your college "vouches" for you.

There are four kinds of people:

| Who                  | What they do                                                                                                                                | Which app                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Student (member)** | Signs up, makes a profile, swipes, matches and chats. They can also use clubs, events, gossip, radar and search when those are switched on. | Web app (`apps/web`) or phone app (`apps/mobile`)    |
| **Visitor**          | Reads the landing page and can file a grievance or an appeal without an account.                                                            | Landing page (`apps/landing`), some public web pages |
| **Moderator**        | Reviews photos, reports, face checks and posts in the admin panels.                                                                         | Admin app (`apps/admin`)                             |
| **Admin**            | Everything a moderator does, plus feature flags, bans, the audit log and lawful requests.                                                   | Admin app (`apps/admin`)                             |

A real-life comparison: think of Vouch as a college fest with a strict entry gate. The gate
(sign-up) checks your college ID. Inside, there are stalls (features), volunteers (moderators)
and an organising committee (admins) with the master switches (flags).

## 2. The main diagram (high-level design)

**HLD** means "high-level design": a picture of the big parts and how they connect, without
small details.

### 2a. Apps, server and data

```mermaid
flowchart LR
  subgraph Clients
    WEB["Web app<br/>apps/web (React + Vite)"]
    MOB["Phone app<br/>apps/mobile (Expo / React Native)"]
    ADM["Admin app<br/>apps/admin (React + Vite)"]
    LAND["Landing page<br/>apps/landing (static HTML)"]
  end

  subgraph Server["Vouch API process (apps/api)"]
    HTTP["HTTP routes<br/>Fastify"]
    WS["Socket gateway<br/>Socket.IO"]
    WRK["Workers<br/>event consumers, jobs, cron"]
    RELAY["Outbox relay"]
  end

  PG[("PostgreSQL<br/>one schema per module")]
  RD[("Redis<br/>cache, rate limits,<br/>queues, socket rooms")]
  S3[("File storage<br/>S3-compatible:<br/>public + private bucket")]
  TR["Recs trainer<br/>apps/recs-trainer (Python cron)"]

  WEB -- "HTTPS JSON" --> HTTP
  MOB -- "HTTPS JSON" --> HTTP
  ADM -- "HTTPS JSON" --> HTTP
  WEB <-- "WebSocket" --> WS
  MOB <-- "WebSocket" --> WS
  HTTP --> PG
  HTTP --> RD
  HTTP --> S3
  WS --> RD
  RELAY -- "reads platform.outbox" --> PG
  RELAY -- "adds jobs" --> RD
  WRK -- "takes jobs" --> RD
  WRK --> PG
  WRK --> S3
  TR -- "reads swipes,<br/>writes vectors" --> PG
  WEB -. "loads photos" .-> S3
  MOB -. "loads photos" .-> S3
```

### 2b. External services

An **external service** is a company's system that Vouch calls over the internet. Each one is
behind a "provider" setting, so a fake version is used in development.

```mermaid
flowchart LR
  API["Vouch API<br/>(apps/api)"]
  WEB["Web / mobile apps"]

  API -- "login codes by email" --> RESEND["Resend<br/>(email)"]
  API -- "SMS codes" --> MSG91["MSG91<br/>(SMS)"]
  API -- "face liveness, face match,<br/>photo moderation" --> REK["AWS Rekognition"]
  API -- "push messages" --> EXPO["Expo Push"]
  API -- "gossip text check" --> OAI["OpenAI Moderation"]
  API -- "bot check (server side)" --> TURN["Cloudflare Turnstile"]
  API -- "errors" --> SENTRY["Sentry"]
  API -- "traces (OTLP)" --> OTEL["Tracing backend<br/>(e.g. Grafana)"]
  API -- "cache purge (optional)" --> CDN["CDN purge URL"]
  WEB -- "bot check widget" --> TURN
  WEB -- "face liveness video" --> REK
  WEB -- "errors" --> SENTRY
  GRAF["Grafana"] -- "scrapes /internal/metrics" --> API
```

Where each one is called in the code:

| Service         | Code                                                                                                                                         | Setting that turns it on                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Resend          | `apps/api/src/modules/identity/adapters/email/resend.js` (also `notifications/adapters/email/alerts.js`)                                     | `EMAIL_PROVIDER=resend`                                        |
| MSG91           | `apps/api/src/modules/identity/adapters/sms/msg91.js`                                                                                        | `SMS_PROVIDER=msg91`                                           |
| AWS Rekognition | `apps/api/src/modules/safety/adapters/face/rekognition.js` (face), `apps/api/src/modules/safety/adapters/moderation/rekognition.js` (photos) | `FACE_PROVIDER=rekognition`, `MODERATION_PROVIDER=rekognition` |
| Expo Push       | `apps/api/src/modules/notifications/adapters/push/expo.js`                                                                                   | `PUSH_PROVIDER=expo`                                           |
| OpenAI          | `apps/api/src/modules/gossip/adapters/moderation/openai.js`                                                                                  | `TEXT_MODERATION_PROVIDER=openai`                              |
| Turnstile       | `apps/api/src/modules/identity/adapters/captcha/turnstile.js` (server check), `apps/web/src/shared/lib/captcha.js` (widget)                  | `CAPTCHA_PROVIDER=turnstile`                                   |
| Sentry          | `apps/api/src/platform/observability.js` → `startErrorReporting`; `apps/web/src/app/monitoring.js`                                           | `SENTRY_DSN`                                                   |
| Tracing         | `apps/api/src/platform/observability.js` → `startTracing`                                                                                    | `OTEL_EXPORTER_OTLP_ENDPOINT`                                  |
| File storage    | `apps/api/src/modules/media/adapters/storage/s3.js`                                                                                          | `R2_*` settings                                                |

The exact adapter files are listed in [02-tech-and-services.md](02-tech-and-services.md).

## 3. Deployment: what runs where

**Deployment** means putting the code on real servers so people can use it.

There are two Render blueprints (a **blueprint** is a file that tells Render which servers to
create):

- `render.free.yaml`: the **free start**. One free Render web service runs everything
  (`ROLE=all`). Its comments say the database is Neon's free Postgres, and paid services are off
  (`SMS_PROVIDER=off`, `MODERATION_PROVIDER=manual`, `FACE_PROVIDER` set by hand).
- `render.yaml`: the **paid plan**. The API (`ROLE=serve`, HTTP and sockets) and a separate
  worker (`ROLE=worker`) run on Render, with Render Postgres, Render Key Value (Redis), a backup
  cron job, the recs trainer cron job and a staging copy.

The code does not say which blueprint production uses today. That is an owner setting, so it is
**Not confirmed**. `docs/infrastructure.md` and `docs/runbooks/free-start.md` describe the free
start. They say file storage is either Cloudflare R2 or Supabase Storage (through its S3
endpoint).

```mermaid
flowchart TB
  subgraph CF["Cloudflare"]
    PAGESW["Pages: web app"]
    PAGESA["Pages: admin app"]
    PAGESL["Pages: landing page"]
    TS["Turnstile"]
  end
  subgraph RENDER["Render (region: Singapore)"]
    APIS["vouch-api<br/>Docker image<br/>free: ROLE=all<br/>paid: ROLE=serve"]
    WORKER["vouch-worker (paid only)<br/>ROLE=worker"]
    KV[("vouch-kv<br/>Key Value (Redis)")]
    CRONB["vouch-backup (paid only)"]
    CRONT["vouch-recs-trainer (paid only)"]
  end
  NEON[("Neon Postgres 17<br/>(free start)")]
  RPG[("Render Postgres<br/>(paid blueprint)")]
  STORE[("S3 storage<br/>Cloudflare R2 or Supabase Storage")]
  AWS["AWS ap-south-1<br/>Rekognition"]
  EXPOB["Expo / EAS<br/>(phone app builds and push)"]

  PAGESW --> APIS
  PAGESA --> APIS
  APIS --> KV
  WORKER --> KV
  APIS --> NEON
  APIS -.-> RPG
  WORKER -.-> RPG
  CRONB -.-> RPG
  CRONT -.-> RPG
  APIS --> STORE
  APIS --> AWS
  APIS --> EXPOB
```

### How a change reaches production

```mermaid
flowchart LR
  DEV["Developer pushes<br/>a branch"] --> PR["Pull request"]
  PR --> CI["GitHub Actions<br/>.github/workflows/ci.yml"]
  CI -- "owner merges" --> MAIN["main branch"]
  MAIN --> DEPLOY[".github/workflows/deploy.yml"]
  DEPLOY --> STG["Staging:<br/>API, backup job,<br/>web + admin Pages,<br/>smoke + browser checks"]
  STG -- "owner approves the<br/>'production' environment" --> PROD["Production:<br/>same commit,<br/>watched 10 minutes,<br/>rollback on failure"]
  MAIN -. "free start: Render<br/>'Manual Deploy' button<br/>(autoDeploy: false)" .-> FREE["vouch-api on the free plan"]
```

- `ci.yml` runs these jobs: `verify` (lint, types, tests), `recs-trainer`, `invariants`, `web`
  (Playwright, run twice), `mobile`, `mobile-native` and `docker`.
- `deploy.yml` starts on every push to `main`. Its first step checks whether staging is set up.
  When the GitHub environment variables are missing, it skips the deploy instead of failing.
- With the free start, `render.free.yaml` has `autoDeploy: false`. The owner deploys by hand. The
  migrations then run when the service starts (`apps/api/src/start-with-migrations.js`).

## 4. The API modules and how they talk

The API is a **modular monolith**. **Monolith** means one program. **Modular** means it is
split inside into separate parts, called modules, with strict rules between them. Think of a
block of flats: one building (one program), but each flat (module) has its own front door
and its own room in the basement (its own database schema).

There are 14 modules in `apps/api/src/modules` (plus `_example`, used only in tests). Each
module has:

- `manifest.js`: what the module offers (routes, events it listens to, jobs, admin panels).
  It is checked by `defineModule` in `apps/api/src/platform/registry.js`.
- `api.js`: the functions other modules may call.
- `application/`: the **use cases** (one function per user action).
- `domain/`: pure rules with no database.
- `adapters/`: the code that talks to the outside: `http/routes.js`, `pg/stores.js`
  (Postgres), `redis/`, `events/`, `jobs/`.

Modules talk in two ways:

1. **Direct calls** to another module's `api.js` when an answer is needed now. For example,
   `matching` asks `safety.blockPolicy.isBlocked(...)` before it makes a match.
2. **Events** when something has happened and others may react later. For example,
   `matching` writes `match.created.v1`, and `chat` opens a conversation.

The arrows below come from `dependsOn` in each manifest ("A → B" means "A may call B").

### 4a. Core modules

```mermaid
flowchart BT
  identity["identity<br/>accounts, login, consents"]
  media["media<br/>uploads, image checks"]
  profiles["profiles"] --> identity
  profiles --> media
  safety["safety<br/>blocks, reports, bans, face"] --> identity
  safety --> media
  safety --> profiles
  discovery["discovery<br/>deck, ranking"] --> identity
  discovery --> profiles
  discovery --> safety
  matching["matching<br/>swipes, matches"] --> identity
  matching --> profiles
  matching --> safety
  matching --> discovery
  chat["chat<br/>messages, games"] --> identity
  chat --> profiles
  chat --> safety
  chat --> matching
  notifications["notifications<br/>push, email"] --> identity
  notifications --> chat
  notifications --> matching
```

### 4b. Feature modules and admin

```mermaid
flowchart BT
  identity["identity"]
  safety["safety"]
  profiles["profiles"]
  media["media"]
  discovery["discovery"]
  matching["matching"]
  gossip["gossip"] --> identity
  gossip --> safety
  events["events"] --> identity
  events --> profiles
  events --> safety
  events --> gossip
  events --> media
  clubs["clubs"] --> identity
  clubs --> media
  clubs --> profiles
  clubs --> safety
  clubs --> gossip
  clubs --> events
  radar["radar"] --> identity
  radar --> profiles
  radar --> safety
  radar --> discovery
  radar --> matching
  search["search"] --> identity
  search --> profiles
  search --> discovery
  search --> matching
  search --> safety
```

`events` also depends on `notifications`. `admin` depends on identity, profiles, safety, clubs,
discovery, gossip, search, chat, events and radar. They are left out above to keep the picture
readable.

The order of these dependencies is checked when the server starts (`bootModules` in
`apps/api/src/platform/registry.js` sorts them and refuses a cycle). Module boundaries are
also checked by `pnpm check:boundaries` (dependency-cruiser, `.dependency-cruiser.cjs`).

**Each module has its own database role.** `apps/api/src/platform/db.js` runs every
transaction as `vouch_<module>` with `SET LOCAL ROLE` (ADR 0010). So the `chat` module cannot
read `identity.users` directly, even by mistake. It must ask the identity module's `api.js`.

## 5. The life of one request

Here is a real request: a student taps **Like** on a profile card.

```mermaid
sequenceDiagram
  autonumber
  actor S as Student
  participant UI as DiscoverPage.jsx<br/>(apps/web)
  participant H as useSwipe<br/>(features-core)
  participant C as api-client<br/>createApiClient → call
  participant F as Fastify<br/>(platform/http.js)
  participant R as matching routes<br/>(adapters/http/routes.js)
  participant U as useCase chain<br/>(platform/use-case.js)
  participant SW as makeSwipe → swipe<br/>(application/swipe.js)
  participant PG as PostgreSQL
  S->>UI: taps Like
  UI->>H: send(card, 'like')
  H->>H: removes the card from the deck at once (optimistic)
  H->>C: swipe(client, {body: {swipeId, targetId, direction}})
  C->>F: POST /v1/swipes + Bearer token + X-App-Version + Idempotency-Key
  F->>F: helmet, CORS, authenticate, rate limit, enforce, zod validation
  F->>R: contractRoute(swipe) handler
  R->>U: handlers.swipe(body, context)
  U->>U: tracing → metrics → authz → validation → flag → idempotency
  U->>SW: run the use case
  SW->>PG: is the target real? is my profile active? blocked? already matched? was the card served?
  SW->>PG: one transaction: insert like, lock the pair, check the like back, maybe create match, write events to outbox
  PG-->>SW: commit
  SW-->>F: { matched: true, matchId }
  F-->>C: 200 JSON (checked against the contract)
  C-->>H: result
  H-->>UI: onMatch(...) → "It's a match!" screen
```

The same steps in words. Each step gives the file and function:

1. **Click.** `apps/web/src/pages/discover/DiscoverPage.jsx` shows `DeckWidget`
   (`apps/web/src/widgets/deck/DeckWidget.jsx`), which calls the `useSwipe` hook from
   `packages/features-core/src/swipe/index.js`.
2. **Hook.** `useSwipe` → `mutationFn` calls the generated `swipe(client, { body })` from
   `packages/api-client/src/generated.js`. A **hook** is a React function that keeps state and
   side effects for a screen. `onMutate` first removes the card, so the screen feels instant.
3. **Client.** `createApiClient` → `call` in `packages/api-client/src/client.js` sends the
   request. It adds `X-App-Version` and an `Idempotency-Key`. If the token has expired
   (`UNAUTHENTICATED`), it refreshes the token once and tries again.
4. **Server gate.** `buildHttpServer` in `apps/api/src/platform/http.js` runs, in order:
   - `helmet` (security headers);
   - `cors` (only allowed web origins);
   - `authHooks` → `authenticate` (reads the token);
   - the Redis **rate limiter**, which limits how many requests one user or IP may send;
   - `enforce` (refuses the request if a token was needed and is missing or wrong).
5. **Route.** `matchingRoutes` in `apps/api/src/modules/matching/adapters/http/routes.js` uses
   `contractRoute(swipe, …)` from `apps/api/src/platform/routes.js`. This checks the body
   against the zod schema in `packages/contracts/src/http/matching.js`. **zod** is a library
   that checks the shape of data, for example "targetId must be a string".
6. **Use-case chain.** `createUseCaseFactory` in `apps/api/src/platform/use-case.js` wraps
   every use case in the same layers: tracing → metrics → authorisation → validation → flag →
   idempotency. **Idempotency** means a repeated request gives the same answer and does no
   extra work. Example: pressing a lift button twice does not call two lifts.
7. **Use case.** `makeSwipe` → `swipe` in `apps/api/src/modules/matching/application/swipe.js`
   checks the target, the profile, blocks and whether the card was served. Then `like`:
   - runs one **transaction** (all-or-nothing database work) through `uow.run`;
   - inserts the like and takes a pair lock (`lockPair` in `apps/api/src/platform/locks.js`);
   - checks whether the other person already liked back;
   - writes `match.created.v1` to the outbox when a match is made.
8. **Response.** The answer is serialised through the contract schema, so no extra field can
   leak. The hook's `onSuccess` calls `onMatch`, and the page shows the match moment.

## 6. Events, the outbox and background jobs

**The problem.** After a match, three things must happen. Chat must open a conversation.
Notifications must push "You have a new match". Discovery must update its statistics. If the
swipe request did all of this itself, it would be slow. And if one step failed, the match could
be half-done.

**The solution: the outbox pattern** (ADR 0008).

- An **outbox** is a table, `platform.outbox`. A module writes the event into it **in the same
  transaction** as its own change. So either both are saved or neither is. Real-life example:
  you put a letter in your office's out-tray at the same moment you file the copy. The
  post-room collects it later.
- The **relay** (`createRelay` in `apps/api/src/platform/events/relay.js`) is the post-room. It:
  - reads unpublished rows (`FOR UPDATE SKIP LOCKED`, so two relays never take the same row);
  - adds one job per listening module to a **BullMQ** queue in Redis, named `evt.<module>`;
  - marks the rows as published.

  The relay wakes on a Postgres `NOTIFY` and also checks every 2 seconds, in case a
  notification was lost.

- A **consumer** (`createConsumer` in `apps/api/src/platform/events/consume.js`) runs the
  module's handler. It first writes a row to `platform.inbox`. If the same event arrives twice,
  the inbox row already exists and nothing runs again.
- **Jobs and cron.** Modules also add their own jobs (for example `media.processImage`) and
  timed jobs. `createJobs` in `apps/api/src/platform/jobs.js` uses four queue classes: `fast`,
  `bulk`, `media` and `external`. A failed job is retried with a growing wait. A job that keeps
  failing goes to a "dead letter" queue, `dlq.<queue>`.

### Real example: `match.created.v1`

```mermaid
sequenceDiagram
  autonumber
  participant SW as matching swipe → like
  participant OB as platform.outbox
  participant RL as relay (createRelay)
  participant Q as Redis queues<br/>evt.chat, evt.notifications, …
  participant CH as chat → onMatchCreated
  participant NO as notifications → onMatchCreated
  participant DI as discovery consumer
  participant WS as Socket emitter
  SW->>OB: INSERT match.created.v1 (same transaction as the match)
  OB-->>RL: NOTIFY platform_outbox
  RL->>OB: SELECT unpublished … FOR UPDATE SKIP LOCKED
  RL->>Q: add job "match.created.v1" to evt.chat, evt.discovery, evt.notifications, evt.profiles, evt.search
  RL->>OB: UPDATE published_at = now()
  Q->>CH: job (inbox row first)
  CH->>CH: open the conversation
  CH->>WS: emitToUser(each user, 'match.new', …)
  Q->>NO: job (inbox row first)
  NO->>NO: push "new match" if the user wants it
  Q->>DI: job → update deck and statistics
```

The listener list (`chat`, `discovery`, `notifications`, `profiles`, `search`) comes from the
`subscribe` blocks of the manifests. See the table in
[00-feature-list.md](00-feature-list.md#d-every-event-and-who-listens-to-it).

**Which process runs this?** The relay, consumers and jobs run only in a role with
`workers: true`, which is `worker` or `all` (`ROLE_CAPABILITIES` in
`apps/api/src/platform/registry.js`). On the free start, one process (`ROLE=all`) does
everything.

## 7. Real-time chat and sockets

A normal HTTP request is like sending a letter: you ask, you get one answer. A **WebSocket**
is like a phone call: the line stays open, so the server can speak first. Vouch uses
**Socket.IO** over WebSocket only.

- **Server.** `createSocketGateway` in `apps/api/src/platform/ws.js`:
  - checks the access token when the socket connects;
  - puts the socket in a **room** called `user:<id>` (`userRoom`). A room is a named group of
    sockets;
  - checks every incoming message against `CLIENT_EVENTS` in
    `packages/contracts/src/socket/index.js`;
  - replies with an "ack" `{ ok, … }`;
  - disconnects a socket whose token has expired.

  Frames larger than 16 KB (`SOCKET_MAX_MESSAGE_BYTES`) are refused.

- **Many servers.** With several API processes, a message may reach a different process from
  the one holding the other person's socket. The Socket.IO Redis adapter shares rooms through
  Redis. `createSocketEmitter` lets any role (even a worker) send to a user's room through Redis.
- **Client.** `packages/realtime` wraps `socket.io-client` for web and mobile.
- **Missed messages.** Live delivery is "best effort". When a phone reconnects, it sends
  `sync` with its last known position, and the server returns what it missed. So nothing is
  lost.

```mermaid
sequenceDiagram
  autonumber
  participant A as Aarav's app
  participant G as Socket gateway (ws.js)
  participant CH as chat module socket handler
  participant PG as PostgreSQL
  participant RD as Redis (rooms)
  participant B as Priya's app
  A->>G: connect (access token)
  G->>G: verify token, join room user:aarav
  A->>G: message.send {conversationId, clientMsgId, kind:'text', body}
  G->>CH: validated payload
  CH->>PG: insert message (seq), maybe outbox event
  CH-->>A: ack {clientMsgId, seq, createdAt}
  CH->>RD: emit to room user:priya → 'message.new'
  RD-->>B: message.new
  B->>G: message.delivered / message.read
  G->>RD: receipt.updated to Aarav (only if both share read receipts)
```

The full chat flow is in [features/16-chat.md](features/16-chat.md).

## 8. Folder structure

| Folder                                  | What it holds                                                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`                              | The server. `src/main.js` starts it. `src/platform/` is the shared core. `src/modules/` holds the 14 modules. `migrations/` holds platform tables and the migration runner. `scripts/` holds operator scripts. `test/` holds the API tests. |
| `apps/web`                              | The student web app (React + Vite). Folders follow "feature-sliced design": `app/` (start-up, routes), `pages/` (one folder per screen), `features/` (one user action each), `widgets/`, `entities/`, `shared/`.                            |
| `apps/mobile`                           | The phone app (Expo, React Native). `src/routes/` is the screen list for expo-router. The other folders mirror `apps/web`.                                                                                                                  |
| `apps/admin`                            | The staff app. `src/pages/` has the login and panels pages. `src/features/` has special tools such as flag switches and user lookup.                                                                                                        |
| `apps/landing`                          | The public landing page: one `index.html` and its images.                                                                                                                                                                                   |
| `apps/recs-trainer`                     | A small Python program that learns from swipes and writes recommendation vectors (feature 12).                                                                                                                                              |
| `packages/contracts`                    | The **single source of truth** for the shape of every API endpoint (`http/`), event (`events/`), socket message (`socket/`), job (`jobs/`) and env setting (`env.js`).                                                                      |
| `packages/api-client`                   | The client that web, mobile and admin use to call the API. `generated.js` is made from the contracts by `pnpm contracts:generate`.                                                                                                          |
| `packages/features-core`                | Shared React hooks with the screen logic (deck, swipe, chat, …) used by both web and mobile.                                                                                                                                                |
| `packages/realtime`                     | The socket client wrapper.                                                                                                                                                                                                                  |
| `packages/domain`                       | Small shared rules used by clients and server.                                                                                                                                                                                              |
| `packages/i18n`                         | All screen text, in English and Hindi.                                                                                                                                                                                                      |
| `packages/ui-web`, `packages/ui-native` | Shared buttons, cards and other components for web and for mobile.                                                                                                                                                                          |
| `packages/ui-tokens`                    | Colours, spacing and font sizes, shared by both UI packages.                                                                                                                                                                                |
| `packages/config`                       | Shared lint and test settings.                                                                                                                                                                                                              |
| `infra`                                 | `grafana/` (dashboards and alerts as code) and `seaweedfs/` (local file storage settings).                                                                                                                                                  |
| `load`                                  | k6 load tests.                                                                                                                                                                                                                              |
| `scripts`                               | Repository scripts: contract generation, deploy helpers, secrets scan, smoke tests.                                                                                                                                                         |
| `docs`                                  | Design decisions (`adr/`), runbooks, phase reports, `ROADMAP.md`, `PROGRESS.md` and this guide.                                                                                                                                             |
| `Dockerfile`, `docker-compose.yml`      | The server image, and local Postgres, Redis and SeaweedFS for development.                                                                                                                                                                  |
| `render.yaml`, `render.free.yaml`       | The two Render blueprints (section 3).                                                                                                                                                                                                      |

Next: [02-tech-and-services.md](02-tech-and-services.md).
