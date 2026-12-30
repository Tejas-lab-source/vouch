# Feature 38 · Operator scripts

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Some jobs have no button in any app, on purpose. An **operator** (the person who runs the
service) runs small command-line scripts instead, for example to add a college, make invite
codes, create a staff account, take a backup or load demo data. They are Node.js files in
`apps/api/scripts/` and `scripts/`.

## 2. Status and flag

**Status: Working.** No flag. Most scripts run in the Render shell (the server's terminal) or
locally with a `.env` file. Scripts that add fake data refuse to run against production.

## 3. What the user sees

The operator types a command and reads the printed result. Students see the effects, for
example a new college in the sign-up list, or an invite code that works.

Common commands (run inside `apps/api`, or with `pnpm --filter @vouch/api …`):

```bash
node scripts/college-add.js --name "Example Institute of Technology" --city Noida --cluster "Noida" --domains mail.example.edu --invite-only
```

```bash
node scripts/invite-create.js --college example.edu --count 50 --uses 1 --expires-days 30 --label "batch 1"
```

```bash
pnpm --filter @vouch/api admin:create --email mod1@example.com --name "Mod One" --role moderator
```

These flags come from each script's `parseArgs` and usage text. `college-add.js` also takes
`--campuses "North,South"` (default one "Main campus"). The names and domains above are fake.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant O as Operator shell
  participant S as invite-create.js
  participant P as Postgres
  O->>S: --college example.edu --count 50
  S->>P: find the college by id or email domain
  S->>S: make 50 random codes
  S->>P: insert SHA-256 hashes into identity.invite_codes
  S-->>O: print the codes once
  Note over O: Hand the codes out. They are never shown again.
```

## 5. Full code flow

Each script below has a `main` function that reads the command line, and an exported function
that does the work, so tests can call it directly.

**Colleges and campuses:**

1. `apps/api/scripts/college-add.js` → `addCollege`: creates the campus cluster (by name, on first
   use) and the college with its student email domains. A domain can belong to one active college
   only. It can also put the college behind invite-only sign-up (the `beta.invite_only` flag's
   campus rule). `campusSlug` makes the campus slug.
2. `apps/api/scripts/colleges-import.js` → `importColleges`: many colleges from a JSON file
   (default `apps/api/scripts/data/india-colleges.json`), each through `addCollege`. Safe to re-run: a
   domain that already exists is reported and skipped. It has a dry-run mode.
3. `apps/api/scripts/college-move.js` → `moveCollege`: moves a college to another cluster. The
   `profiles.collegeClusters` job (every 10 minutes) then moves the students and rebuilds their
   decks ([feature 13](13-discovery-settings-and-clusters.md)).
4. `apps/api/scripts/campus-backfill.js`: sets `identity.users.campus_id` for students of colleges
   with exactly one campus ([feature 07](07-campus.md)).

**Invites and staff:**

5. `apps/api/scripts/invite-create.js` → `createInvites`: codes for one college. Only SHA-256
   hashes are stored in `identity.invite_codes`. The codes are printed once.
6. `apps/api/scripts/admin-create.js` → `createAdminAccount`: the only way to create staff. It
   stores the email as an HMAC, the password as a scrypt hash and a new TOTP secret encrypted with
   `ADMIN_TOTP_KEY`. It prints the password (if generated) and the `otpauth://` link once, to scan
   with an authenticator app ([feature 34](34-admin-console.md)).

**Data:**

7. `apps/api/scripts/seed.js` → `seed` (`pnpm db:seed`): 2,000 fixed synthetic users for local
   work and tests. The same seed always gives the same rows (`buildSeedData`).
8. `apps/api/scripts/demo-data.js` (`demo:add` / `demo:remove`): realistic demo content around
   one real member (`findViewer`, `buildDemoRows`, `insertDemoRows`, `removeDemoRows`). Every demo
   person says so in their bio and photos. `productionGuard` refuses `add` when
   `NODE_ENV=production`, and allows `remove` there only with an override flag.
9. `apps/api/scripts/clubs-dev-seed.js` (`clubs:seed` / `clubs:unseed`): fake clubs for local
   databases only (it refuses production hosts). `apps/api/scripts/clubs-reconcile.js`
   recomputes club counters.

**Storage, backups and queues:**

10. `apps/api/scripts/storage-init.js` (`pnpm storage:init`): sets up the local storage buckets and
    their CORS rules (allowed web origins such as `http://localhost:5173`).
11. `apps/api/scripts/backup.js` → `runBackup`: the nightly backup (a Render cron job).
    `pg_dump --format=custom`, upload to R2 under the private `backups/<environment>/` prefix,
    delete dumps older than 14 days (`retentionDays`), and record the run in
    `platform.backup_runs`. `fetchBackup`, `prepareRestore` and `restoreInto` restore a dump.
12. `apps/api/scripts/dlq.js` → `listDeadLetters` and `replayDeadLetters`: see and replay failed
    jobs ([feature 37](37-background-jobs.md)).

**Root `scripts/` (setup and deploy):**

13. `scripts/dev-keys.js` (`pnpm dev:keys`): local Ed25519 signing keys for access tokens.
14. `scripts/gen-secrets.js`: prints the secrets a new environment needs, only to the screen.
15. `scripts/deploy-preflight.js`: checks the deploy has every secret and variable before it starts.
16. `scripts/deploy-pages.sh`, `scripts/pages-headers.js` and `scripts/landing-build.js`: build
    and deploy the web, admin and landing sites ([feature 33](33-landing-page.md)).
17. `scripts/deploy-watch.js`: after a deploy, watches `/ready` and the error rate, and fails (so
    the workflow rolls back) when too many requests return 5xx
    ([feature 39](39-health-and-monitoring.md)).
18. `scripts/check-cdn-rules.js`: checks that the CDN refuses every private prefix (`backups/`,
    `id-cards/`, `private-photos/`).
19. `scripts/secrets-scan.js` (`pnpm check:secrets`), `scripts/contracts-generate.js`
    (`pnpm contracts:generate`) and `scripts/contracts-diff.js`: checks used by CI.
20. `scripts/gossip-eval.js`: a manual evaluation of Gossip moderation with a real OpenAI key. It
    is not part of CI.

Load-test helpers (`load-prepare.js`, `load-warm.js`, `bench-deck.js` and others in
`apps/api/scripts/`) are for test environments only.

## 6. Data flow with fake examples

`invite-create.js --college example.edu --count 2` prints something like:

```text
7KQ2-M9XA-P3RT-8WZD
H4NB-2CEF-QJ6S-VT9K
```

and stores two rows in `identity.invite_codes` with `code_hash` (SHA-256), `college_id`,
`max_uses` 1 and `expires_at`. The plain codes are not stored. A code is 16 characters in groups
of 4 (`formatInviteCode` in `apps/api/src/modules/identity/domain/invite.js`). The codes above are
fake.

## 7. Tables and Redis keys

`platform.colleges`, `platform.campus_clusters`, `platform.campuses`, `identity.invite_codes`,
`identity.users` (campus backfill), `admin.admin_users`, `platform.feature_flags` (invite-only
rule), `platform.backup_runs` and the BullMQ dead-letter queues in Redis.

## 8. External services

Cloudflare R2 (backups and storage), Render (where the scripts run), Cloudflare Pages (deploys)
and OpenAI (only `gossip-eval.js`, by hand).

## 9. Security checks and limits

- Invite codes and staff emails are stored only as hashes.
- Passwords and TOTP links are printed once and never saved in plain text.
- Demo and seed scripts refuse to add data to production.
- `gen-secrets.js` writes nothing to disk and sends nothing anywhere.
- Backups go to a private prefix that the CDN never serves, checked by `check-cdn-rules.js`.

## 10. What can go wrong

| Problem                                  | What happens                                               |
| ---------------------------------------- | ---------------------------------------------------------- |
| Domain already used by an active college | `addCollege` refuses it                                    |
| Running `demo:add` on production         | `productionGuard` refuses                                  |
| Backup upload fails                      | The run is not recorded, so the backup-age alert fires     |
| Codes lost after printing                | Make new ones. Old hashes cannot be turned back into codes |

## 11. Tests that cover it

- `apps/api/test/scripts/backup.integration.test.js` and
  `apps/api/test/scripts/restore.integration.test.js`.
- `apps/api/test/scripts/dlq.integration.test.js`.
- `apps/api/test/scripts/colleges-import.integration.test.js`.
- `apps/api/test/scripts/demo-data-guard.test.js` and
  `apps/api/test/scripts/clubs-seed-guard.test.js`.
- `apps/api/test/scripts/dev-keys.test.js` and `apps/api/test/scripts/cdn-rules.test.js`.
- `apps/api/test/modules/identity/identity.integration.test.js` (invites and colleges) and
  `apps/api/test/modules/phase10/harness.js` (staff accounts).

## 12. Summary

1. Operator scripts do the jobs that have no app screen.
2. Colleges, invite codes and staff accounts are created by scripts.
3. Secrets and codes are printed once and stored only as hashes.
4. Nightly backups go to private storage and are recorded for alerts.
5. Scripts that add fake data refuse to run on production.
