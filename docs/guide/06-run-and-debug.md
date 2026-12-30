# Run it locally and debug it

> New word? See the [glossary](07-glossary.md). All pages: [guide index](README.md).

This page shows how to run Vouch on your own computer, where to look when something breaks, and
how to follow one request through the system. The steps come from `README.md`,
`docker-compose.yml`, `package.json` and `packages/contracts/src/env.js`.

## 1. What you need

- **Node.js 24** (the version is in `.nvmrc`, and `package.json` says `>=24 <25`).
- **pnpm 10** through Corepack. The exact version is pinned in `package.json` → `packageManager`.
- **Docker** with Compose v2, for Postgres, Redis and file storage, and for the integration tests.

## 2. Start everything

Run these from the repository root.

1. Use Node 24 and turn on Corepack:

   ```bash
   nvm use
   ```

   ```bash
   corepack enable
   ```

2. Install the packages:

   ```bash
   pnpm install
   ```

3. Make your local settings file. It holds only placeholder values and git ignores it:

   ```bash
   cp .env.example .env
   ```

4. Make local token-signing keys (written into `.env` by `scripts/dev-keys.js`):

   ```bash
   pnpm dev:keys --write
   ```

5. Start Postgres 17, Redis 7 and SeaweedFS (S3-style file storage). Data is lost on
   `docker compose down`:

   ```bash
   docker compose up -d --wait
   ```

6. Create the schemas, roles and fake seed data (2,000 made-up users). Both are safe to run again:

   ```bash
   pnpm db:migrate && pnpm db:seed
   ```

7. Create the storage buckets:

   ```bash
   pnpm storage:init
   ```

8. Run the API in watch mode (it restarts when you save a file):

   ```bash
   pnpm --filter @vouch/api dev
   ```

9. In a second terminal, run the web app:

   ```bash
   pnpm --filter @vouch/web dev
   ```

10. Optional: the admin app, and the mobile app with Expo:

    ```bash
    pnpm --filter @vouch/admin dev
    ```

    ```bash
    pnpm --filter @vouch/mobile dev
    ```

| What                       | Address                                                                |
| -------------------------- | ---------------------------------------------------------------------- |
| API                        | `http://localhost:3000`                                                |
| Health and readiness       | `http://localhost:3000/health`, `http://localhost:3000/ready`          |
| API explorer (OpenAPI)     | `http://localhost:3000/docs`                                           |
| Metrics                    | `http://localhost:9464/metrics`                                        |
| Web app                    | `http://localhost:5173` (Vite sends `/v1` and `/socket.io` to the API) |
| Admin app                  | `http://localhost:5174`                                                |
| Postgres / Redis / storage | `127.0.0.1:5432` / `6379` / `8333`                                     |

## 3. Sign in locally

In development the outside services are replaced by fake **adapters** (small pieces of code that
pretend to be the real service). The code defaults are:

| Setting                    | Default   | What it does locally                                    |
| -------------------------- | --------- | ------------------------------------------------------- |
| `EMAIL_PROVIDER`           | `console` | The sign-in code is written to the API log, not emailed |
| `CAPTCHA_PROVIDER`         | `dev`     | The bot check always passes                             |
| `SMS_PROVIDER`             | `dev`     | SMS codes are logged                                    |
| `FACE_PROVIDER`            | `dev`     | A fake face check                                       |
| `MODERATION_PROVIDER`      | `dev`     | A fake photo check                                      |
| `TEXT_MODERATION_PROVIDER` | `fake`    | A fake Gossip text check                                |
| `PUSH_PROVIDER`            | `log`     | Push messages are logged                                |

Example:

1. Open `http://localhost:5173/sign-in`.
2. Type a fake address at a seeded college, for example `aarav@northfield.example.edu` (the seed
   colleges are in `apps/api/scripts/seed.js`).
3. In the API terminal, find the line `development email: sign-in code`. The field `devOtp` holds
   the 6-digit code. The email address itself is never logged: only an 8-character HMAC prefix.
   This comes from `createConsoleEmailProvider` in
   `apps/api/src/modules/identity/adapters/email/console.js`.
4. Type the code and finish sign-up.

To use the admin app, create a staff account with the only script that can do so:

```bash
pnpm --filter @vouch/api admin:create --email staff@example.com --name "Test Staff" --role admin
```

It prints the password and a TOTP secret to add to an authenticator app
([feature 38](features/38-operator-scripts.md)).

Some features are off by default. For example Radar needs `RADAR_ENABLED=true` in `.env`. See the
flag list in [00-feature-list.md](00-feature-list.md).

## 4. Run the checks

| Command                        | What it checks                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| `pnpm lint`                    | ESLint; any warning fails                                                                   |
| `pnpm format:check`            | Prettier formatting (`pnpm format` fixes it)                                                |
| `pnpm typecheck`               | Type checks on the JavaScript through JSDoc (`tsc --checkJs`)                               |
| `pnpm check:boundaries`        | Modules only import what they are allowed to (dependency-cruiser)                           |
| `pnpm test`                    | Vitest in every package. API tests start real Postgres and Redis in Docker (Testcontainers) |
| `pnpm test:invariants`         | Long random tests of rules that must always be true                                         |
| `pnpm --filter @vouch/web e2e` | Playwright browser tests of the web app                                                     |
| `pnpm contracts:check`         | The OpenAPI file matches the zod contracts                                                  |
| `pnpm check:secrets`           | No secret was committed                                                                     |

CI runs these in `.github/workflows/ci.yml` (jobs `verify`, `recs-trainer`, `invariants`, `web`,
`mobile`, `mobile-native` and `docker`).

## 5. Where to look when something breaks

| Symptom                                                                       | Look here first                                                                                                                                                         |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API will not start                                                            | The error names a bad setting. All settings are checked by zod in `packages/contracts/src/env.js`.                                                                      |
| `/ready` says `not_ready`                                                     | The `checks` field says which one failed: Postgres, Redis or migrations. Run `docker compose ps` and `pnpm db:migrate`.                                                 |
| A screen shows an error                                                       | The error body has a `code` and a `requestId`. Search the API log for that `requestId`. Error codes are in `packages/contracts`, and their messages in `packages/i18n`. |
| Something should happen after an action but does not (no match push, no deck) | It is an event. Check `platform.outbox` (is the event saved and published?), `platform.inbox` (did the module consume it?) and the dead-letter queue. See below.        |
| A job keeps failing                                                           | `node apps/api/scripts/dlq.js` lists jobs in the dead-letter queues and can replay them ([feature 37](features/37-background-jobs.md)).                                 |
| A feature is missing in the app                                               | Check its flag: `GET /v1/config` shows what the app was told, and the admin Flags panel shows the stored flag ([feature 36](features/36-app-config.md)).                |
| A socket does not connect                                                     | The access token may have expired. Check the API log for `ws` lines and `apps/api/src/platform/ws.js`.                                                                  |
| Tests hang                                                                    | Docker is not running, so Testcontainers cannot start Postgres and Redis.                                                                                               |

Useful SQL to check an event (run with `psql` against the local database):

```sql
SELECT id, name, version, published_at FROM platform.outbox ORDER BY id DESC LIMIT 5;
```

## 6. Follow one request from start to end

Every request gets an id. You can follow it everywhere.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant H as http.js
  participant U as use-case.js
  participant D as Postgres
  participant L as Log
  B->>H: POST /v1/swipes (x-request-id optional)
  H->>H: genReqId or reuse x-request-id
  H->>H: authenticate, rate limit, enforce
  H->>U: run the use case with zod-checked input
  U->>D: SET LOCAL ROLE vouch_matching, write rows and outbox
  U->>L: log line with requestId, traceId, module
  H-->>B: response with x-request-id header
```

Step by step:

1. `apps/api/src/platform/http.js` gives the request an id. It reuses the `x-request-id` header if
   you send one, otherwise it makes a new UUID (`genReqId`). It stores the id and the trace id in
   the async context (`enterContext` in `apps/api/src/platform/context.js`).
2. The auth hooks and the global rate limit run ([05-security-and-privacy.md](05-security-and-privacy.md)).
3. The route calls a **use case** through `apps/api/src/platform/use-case.js`. The input is checked
   with zod. The use case runs in a transaction as its module's database role.
4. Every log line from this point carries `requestId`, `traceId` and `module`
   (`createLogger` in `apps/api/src/platform/logger.js`).
5. If the use case emits an event, the outbox row is written in the same transaction. Its consumers
   run later in the worker with their own log lines ([feature 37](features/37-background-jobs.md)).
6. The response carries the `x-request-id` header. Error bodies also carry `requestId`.

Tip: send your own id to find your request easily:

```bash
curl -H 'x-request-id: my-test-1' http://localhost:3000/health
```

With `OTEL_EXPORTER_OTLP_ENDPOINT` set, the same request also appears as a trace in your tracing
tool ([feature 39](features/39-health-and-monitoring.md)).

## 7. More operator guides

The `docs/runbooks/` folder has step-by-step guides for real incidents, for example
`docs/runbooks/incident.md`, `docs/runbooks/restore.md` and `docs/runbooks/face-signup.md`.
`docs/ops/` covers the database, Redis and flags.
