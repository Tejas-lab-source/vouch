# Deploy secrets and variables

The Deploy workflow (`.github/workflows/deploy.yml`) reads its configuration from two GitHub
environments, `staging` and `production` (GitHub → repository Settings → Environments). The
first step of each job, `scripts/deploy-preflight.js`, stops the run before anything is
deployed and names every missing value as an error annotation, for example:

```
Error: RENDER_API_KEY is not set in the "staging" environment (GitHub → Settings → Environments → staging → Environment secrets): Render API key (Account settings → API keys).
Deploy stopped: 1 required value(s) missing in "staging": RENDER_API_KEY. See docs/runbooks/deploy-secrets.md.
```

Run the same check locally with the values exported:

```bash
node scripts/deploy-preflight.js --env staging
```

## Required in both environments

| Name                                       | Kind     | Where to find it                                                                                                                          |
| ------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `RENDER_API_KEY`                           | secret   | Render dashboard → Account settings → API keys → Create API key. One key can serve both environments; keep it in each.                    |
| `CLOUDFLARE_API_TOKEN`                     | secret   | Cloudflare → My profile → API tokens → template "Edit Cloudflare Workers" or a custom token with Account → Cloudflare Pages → Edit.       |
| `RENDER_SERVICE_ID`                        | variable | The API web service (`vouch-api` / `vouch-api-staging`): its dashboard URL ends in `srv-…`; that is the id.                               |
| `RENDER_BACKUP_SERVICE_ID`                 | variable | The backup cron job (`vouch-backup` / `vouch-backup-staging`), `srv-…` the same way.                                                      |
| `API_URL`, `WEB_URL`, `ADMIN_URL`          | variable | The public origins (no trailing slash).                                                                                                   |
| `CDN_URL`                                  | variable | The public photo CDN origin (R2 custom domain).                                                                                           |
| `UPLOAD_ORIGIN`                            | variable | The storage S3 endpoint origin, added to the CSP. Since ADR 0146 no image goes from the browser to storage, so it is not used by uploads. |
| `CLOUDFLARE_ACCOUNT_ID`                    | variable | Cloudflare dashboard → any zone → Overview, right column "Account ID".                                                                    |
| `PAGES_PROJECT_WEB`, `PAGES_PROJECT_ADMIN` | variable | The Cloudflare Pages project names.                                                                                                       |

## Required in production only

| Name                   | Kind   | Why                                                                                                                    |
| ---------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| `METRICS_SCRAPE_TOKEN` | secret | The same value as the API's `METRICS_SCRAPE_TOKEN`; the 10-minute post-deploy watch reads `/internal/metrics` with it. |

## Conditional and optional

| Name                                                                | Kind     | Effect when missing                                                                                                    |
| ------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `PAGES_PROJECT_LANDING`                                             | variable | Landing page not deployed. When set, `SITE_URL` becomes required.                                                      |
| `RENDER_WORKER_SERVICE_ID`                                          | variable | The worker (`vouch-worker`, `srv-…`) is not deployed by the workflow. Set it: production runs the API as `ROLE=serve`. |
| `SENTRY_AUTH_TOKEN`                                                 | secret   | Source maps are not uploaded.                                                                                          |
| `SENTRY_ORG`, `SENTRY_INGEST`, `SENTRY_DSN_WEB`, `SENTRY_DSN_ADMIN` | variable | Browser errors are not reported.                                                                                       |
| `TURNSTILE_SITE_KEY`                                                | variable | The sign-up bot check widget cannot load (production sign-up needs it).                                                |

The full list of names also lives in `docs/infrastructure.md` (checklist B1, B3, B5, B9).

## Alternative: Render auto-deploy

If the GitHub workflow is not wanted (for example before the secrets exist), Render can deploy
by itself:

1. In each Render service (`vouch-api`, `vouch-worker`, `vouch-backup`), Settings → Build &
   Deploy → Auto-Deploy: **On Commit** (or "After CI checks pass" so a red CI never ships),
   branch `main`.
2. Migrations still run: the Blueprint's `preDeployCommand` (`node migrations/run.js up`) runs
   before every deploy.
3. Web and admin are not deployed by Render: connect the Cloudflare Pages projects to the
   repository (Pages → project → Settings → Builds) or run `scripts/deploy-pages.sh` by hand.

What you lose: the staging-first promotion, the smoke and browser checks on staging, the owner
approval gate, the 10-minute watch and the automatic API rollback. Use the workflow for
production once the secrets are set; do not run both (two deploys of one commit race).
