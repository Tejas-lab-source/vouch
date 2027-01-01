# Free start: production on free plans, paid services added one by one

The owner's starting setup (December 2026): the real production app (`NODE_ENV=production`),
on free plans, with every paid service switched off **safely** until it is bought. Nothing is
skipped or auto-approved: a service that is off either refuses (the feature is unavailable)
or hands the work to a person.

Blueprint: `render.free.yaml`. The full paid setup is `render.yaml` (`docs/infrastructure.md`).

## What runs, and where

| Part                        | Service (free plan)                  | Limit to know                                         |
| --------------------------- | ------------------------------------ | ----------------------------------------------------- |
| API, sockets, jobs          | Render free web service (`ROLE=all`) | Sleeps after ~15 min idle; the next visit waits ~1min |
| Redis (queues, rate limits) | Render free Key Value                | 25 MB, not persisted                                  |
| Postgres 17                 | Neon free                            | 0.5 GB; use the **direct** (not `-pooler`) URL        |
| Web app, admin, landing     | Cloudflare Pages                     | —                                                     |
| Photos                      | Cloudflare R2                        | 10 GB free                                            |
| Captcha                     | Cloudflare Turnstile                 | —                                                     |
| Login emails                | Resend                               | 3,000 a month; needs the domain verified              |

The migrations run when the service starts (free services have no pre-deploy step). They are
expand-only, so a restart is always safe; a failed migration stops the start.

**The domain is needed before anyone else can use the app:** Resend sends to other people
only from a verified domain, and the web app and the API must share a site for the login
cookie (`SameSite=Strict`). Everything else can be set up before it.

## Paid services: off until bought

| Service          | Setting while off                             | What students see                                                     | To switch on                                                                                          |
| ---------------- | --------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| AWS Rekognition  | `MODERATION_PROVIDER=manual`                  | Photos show "in review" until a moderator approves them (admin panel) | `MODERATION_PROVIDER=rekognition`, `MODERATION_AWS_ACCESS_KEY_ID`, `MODERATION_API_KEY`               |
| MSG91 (SMS)      | `SMS_PROVIDER=off`, `ID_CARD_FALLBACK=false`  | No "sign up with your student ID" option (college email only)         | `SMS_PROVIDER=msg91` and the MSG91/DLT values; then, with face checks on too, `ID_CARD_FALLBACK=true` |
| AWS face checks  | `FACE_PROVIDER=off`, `ID_CARD_FALLBACK=false` | As above; a moderator's "verify your face" request cannot be done     | `FACE_PROVIDER=rekognition` and the `vouch-face` values                                               |
| OpenAI           | `GOSSIP_ENABLED=false`                        | No Gossip tab                                                         | `docs/runbooks/gossip.md`                                                                             |
| Render paid plan | free web service                              | Slow first visit after idle                                           | Render → `vouch-api` → Settings → Instance type → Starter (no other change)                           |

The API refuses to start with `ID_CARD_FALLBACK=true` while SMS or face checks are off (an
ID-card account would be stuck), and still refuses the development providers (`dev`, `console`,
`log`) in production.

**While photos are checked by hand:** open the admin panel's photo review queue at least daily.
Students cannot finish their profile until two photos are approved.

## First deploy, step by step

1. Neon: create a project (Postgres 17, region Singapore). Copy the **direct** connection string.
2. Generate the secrets on your own computer: `node scripts/gen-secrets.js production`. Keep
   `EMAIL_HMAC_SECRET`, `ADMIN_TOTP_KEY`, `PII_ENCRYPTION_KEY` and `PHONE_HMAC_SECRET` in a password
   manager: changing or losing them locks users out of their accounts or their data.
3. Render → New → Blueprint → this repository → Blueprint file `render.free.yaml`. Fill in
   every value it asks for (the comments in the file say where each comes from).
4. Render → `vouch-api` → Manual Deploy. The log shows the migrations, then the server start.
   `https://vouch-api-….onrender.com/ready` answers `ready`.
5. The first staff account, the college and invite codes: free services have no Render Shell,
   so run `admin-create.js`, `college-add.js` and `invite-create.js` (`docs/OPERATIONS.md`) from
   your own computer in `apps/api`, with the service's settings in a local `.env` file that is
   never committed (the same values as in Render; `DATABASE_URL` is the Neon URL).

## Moving to the paid setup

When real students arrive: create the `render.yaml` Blueprint (paid plans, separate worker,
backups, staging), point it at the same Neon database or restore a dump into Render Postgres
(`docs/runbooks/restore.md`), and copy the same secrets. Never generate new values for the
secrets in step 2.

Phase 33: to keep the free hours within limits (evening pinger, expected Render and Neon hours,
and the cheapest paid setup for launch week), see [server-awake.md](server-awake.md).
