# Glossary

Every technical word used in this guide, in one simple line each. Sorted A to Z.

| Word                    | Meaning                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| AAD                     | Extra data mixed into encryption so a sealed value only opens for the right owner and purpose.                                     |
| Access token            | A short-lived (15 minute) signed pass sent with every API request.                                                                 |
| Adapter                 | Code that connects a module to an outside thing (Postgres, Redis, Resend, AWS), so it can be swapped for a fake in tests.          |
| ADR                     | Architecture Decision Record: a short file in `docs/adr/` that explains why a choice was made.                                     |
| AES-256-GCM             | A strong, standard way to encrypt data that also detects tampering.                                                                |
| API                     | Application Programming Interface: the set of URLs the apps call to read and change data.                                          |
| API client              | The shared package `packages/api-client` that the apps use to call the API.                                                        |
| Appeal                  | A request from a banned person to look at the ban again.                                                                           |
| Audience (`aud`)        | The part of a token that says who it is for: `vouch:user` or `vouch:admin`.                                                        |
| Audit log               | A list of every staff action (`admin.audit_log`), written in the same transaction as the action.                                   |
| Backoff                 | Waiting a bit longer before each retry of a failed job.                                                                            |
| Biometric               | Data about a body, such as a face template. Needs its own consent.                                                                 |
| Block                   | Hiding two people from each other everywhere, for good.                                                                            |
| BullMQ                  | The library that runs background jobs from queues stored in Redis.                                                                 |
| Bundle                  | The JavaScript files a browser downloads for the web app.                                                                          |
| Cache                   | A quick copy of data kept nearby (often in Redis) so it does not have to be fetched again.                                         |
| Campus                  | One site of a college. A college can have several.                                                                                 |
| Cluster (discovery)     | A group of colleges whose students can see each other.                                                                             |
| Code default            | The value a setting has when nobody sets it (written in `packages/contracts/src/env.js`).                                          |
| Consent                 | A recorded "yes" from the user for one purpose, in `identity.consents`.                                                            |
| Consumer                | Code in a module that reacts to an event from another module.                                                                      |
| Contract                | A zod schema in `packages/contracts` that fixes the exact shape of a request, response or event.                                   |
| CORS                    | A browser rule that says which websites may call the API.                                                                          |
| Cron                    | A timetable written like `17 3 * * *` (every day at 03:17) for jobs that run on a schedule.                                        |
| CSP                     | Content Security Policy: a header that tells the browser which scripts and sources a page may use.                                 |
| Cursor (paging)         | A marker that says "continue the list from here".                                                                                  |
| Dead-letter queue (DLQ) | A queue where a job goes after it fails every retry, so a person can look at it.                                                   |
| Deck                    | The list of profiles shown to someone to swipe on.                                                                                 |
| Deletion task           | A row in `platform.deletion_tasks` that tracks one module erasing a deleted user's data.                                           |
| Discovery               | The module that chooses who appears in each deck.                                                                                  |
| DPDP                    | India's Digital Personal Data Protection Act, the privacy law Vouch follows.                                                       |
| EdDSA                   | The signature method used for Vouch tokens (with Ed25519 keys).                                                                    |
| Endpoint / route        | One API address and method, for example `POST /v1/swipes`.                                                                         |
| Environment variable    | A setting given to a program from outside, for example `LOG_LEVEL=info`.                                                           |
| Event                   | A saved message such as `match.created.v1` that says "this happened", for other modules.                                           |
| Expo                    | The toolkit used to build the mobile app, and the service that delivers its push messages.                                         |
| Face template           | A list of numbers that describes a face, kept by AWS, never an image.                                                              |
| Fail closed / fail open | When a check cannot run: closed means "refuse", open means "allow and log".                                                        |
| Fastify                 | The Node.js web server library the API uses.                                                                                       |
| Feature flag            | An on/off switch for a feature, stored in `platform.feature_flags` and changed in the admin console.                               |
| FSD                     | Feature-Sliced Design: the folder layout of the web and mobile apps (`app`, `pages`, `widgets`, `features`, `entities`, `shared`). |
| Gossip                  | The anonymous campus posts feature.                                                                                                |
| Grafana                 | A website that draws charts from metrics and sends alerts.                                                                         |
| Grievance               | A formal complaint that the law says must be answered within a set time.                                                           |
| Hash                    | A one-way fingerprint of data; you cannot get the data back from it.                                                               |
| Health check            | A URL (`/health`, `/ready`) that says whether the server is working.                                                               |
| Helmet                  | A Fastify plugin that adds safe HTTP headers.                                                                                      |
| HMAC                    | A hash made with a secret key, so only Vouch can make or check it.                                                                 |
| httpOnly cookie         | A cookie that page scripts cannot read, which protects the refresh token.                                                          |
| i18n                    | Internationalisation: the shared text strings in `packages/i18n` (English, some Hindi).                                            |
| Idempotency key         | A unique key sent with a request so that sending it twice has the same effect as once.                                             |
| Inbox                   | The table `platform.inbox` that records which events a module has already handled.                                                 |
| Invariant               | A rule that must always be true, tested with many random inputs.                                                                   |
| Invite code             | A 16-character code needed to join an invite-only college.                                                                         |
| Job                     | A piece of work done in the background by the worker, for example resizing a photo.                                                |
| JSDoc                   | Comments in JavaScript that describe types, so `tsc` can check them.                                                               |
| JWT                     | JSON Web Token: the signed token format used for sign-in.                                                                          |
| Legal hold              | A lock that stops a user's data from being deleted while a legal case is open.                                                     |
| Liveness check          | A camera test that proves a real person is present, not a photo.                                                                   |
| Manifest                | A module's `manifest.js` that lists its events, jobs, schedules and admin panels.                                                  |
| Match                   | Two people who both liked each other. A chat opens for them.                                                                       |
| Mermaid                 | A text language for drawing diagrams that GitHub shows as pictures.                                                                |
| Metrics                 | Numbers measured over time, such as request speed or queue length.                                                                 |
| MFA                     | Multi-factor authentication: more than a password, for example a TOTP code.                                                        |
| Migration               | A SQL file that changes the database structure, applied in order.                                                                  |
| Moderation              | Checking photos and text for content that breaks the rules.                                                                        |
| Module                  | One part of the API with its own folder, tables and database role, for example `chat`.                                             |
| Modular monolith        | One program made of separate modules that talk only through clear interfaces and events.                                           |
| NCII                    | Non-consensual intimate images: the most urgent kind of report, handled within 2 hours.                                            |
| NOTIFY / LISTEN         | A Postgres feature that wakes up a waiting program when something changes.                                                         |
| OpenAPI                 | A standard file that describes every API route, served at `/docs`.                                                                 |
| OpenTelemetry (OTel)    | A standard way to record traces of requests across services.                                                                       |
| OTP                     | One-time password: the 6-digit code sent by email or SMS.                                                                          |
| Outbox                  | The table `platform.outbox` where events are saved in the same transaction as the change.                                          |
| Panel                   | One screen in the admin console, declared in a module's manifest.                                                                  |
| PII                     | Personally identifiable information, such as an email or phone number.                                                             |
| pino                    | The fast JSON logging library the API uses.                                                                                        |
| Playwright              | A tool that drives a real browser to test the web app.                                                                             |
| pnpm                    | The package manager used in this repository.                                                                                       |
| Postgres                | The main database.                                                                                                                 |
| Presence                | Whether someone is online right now (kept in Redis).                                                                               |
| Prettier                | A tool that formats code and Markdown the same way everywhere.                                                                     |
| Push notification       | A message that appears on a phone even when the app is closed.                                                                     |
| Queue                   | A waiting line of background jobs in Redis.                                                                                        |
| Radar                   | The feature that shows people nearby on campus, only by rough distance bands.                                                      |
| Rate limit              | A cap on how often something can be done in a time window.                                                                         |
| Redaction               | Replacing secret values in logs with `[redacted]`.                                                                                 |
| Redis                   | A fast in-memory store used for caches, rate limits, queues and presence.                                                          |
| Refresh token           | A long-lived (30 day) token used only to get new access tokens.                                                                    |
| Rekognition             | Amazon's image service, used for photo checks and face checks.                                                                     |
| Relay                   | The process that reads unpublished outbox events and puts them on queues.                                                          |
| Render                  | The hosting service that runs the API in production.                                                                               |
| Resend                  | The email service that sends sign-in codes and staff emails.                                                                       |
| Retention               | How long data is kept before it is deleted.                                                                                        |
| Role (database)         | A Postgres user such as `vouch_chat` that can only touch its own module's tables.                                                  |
| Role (server)           | What a running process does: `api`, `ws`, `serve`, `worker` or `all`.                                                              |
| Role (staff)            | What a staff member may do: `moderator` or `admin`.                                                                                |
| scrypt                  | A slow password-hashing method that makes guessing passwords expensive.                                                            |
| Seed                    | Fake data loaded into a local database for testing.                                                                                |
| Sentry                  | A service that collects crash and error reports.                                                                                   |
| Session                 | One signed-in device, stored in `identity.auth_sessions`.                                                                          |
| Signed URL              | A link to a private file that works only for a short time.                                                                         |
| Socket (socket.io)      | A live two-way connection used for chat and live updates.                                                                          |
| SQL                     | The language used to read and write the Postgres database.                                                                         |
| Swipe                   | Liking or passing on a profile.                                                                                                    |
| Testcontainers          | A library that starts real Postgres and Redis in Docker for tests.                                                                 |
| TOTP                    | Time-based one-time password: the 6-digit code from an authenticator app.                                                          |
| Trace id                | An id that ties together every log line and span of one request.                                                                   |
| Transaction             | A group of database changes that all happen, or none do.                                                                           |
| Turbo                   | The tool that runs scripts across all packages (`turbo.json`).                                                                     |
| Turnstile               | Cloudflare's bot check, used before sending sign-in codes.                                                                         |
| Unit of work (`uow`)    | The helper that runs a use case and its outbox writes in one transaction.                                                          |
| Use case                | One business action, such as "send a message", in a module's `application` folder.                                                 |
| UUID                    | A long random id, such as `6f1c2a…`.                                                                                               |
| Vite                    | The tool that builds and serves the web and admin apps.                                                                            |
| Vitest                  | The test runner used for unit and integration tests.                                                                               |
| Worker                  | A server process that runs background jobs and consumers.                                                                          |
| zod                     | A library that checks data has the right shape at the edges of the system.                                                         |
