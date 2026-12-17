// @ts-check
/**
 * Checks, before anything is deployed, that the GitHub environment has every secret and
 * variable the deploy job needs (Phase 27). Without it a missing value shows up minutes later
 * as an unclear failure (an empty service id, a 401 from Render). Missing values are named
 * one per line, as GitHub error annotations, with where to set them.
 *
 *   node scripts/deploy-preflight.js --env staging
 *   node scripts/deploy-preflight.js --env production
 *
 * Reads the values from the process environment: the workflow step passes each secret and
 * variable through `env:`. Exit 1 when a required value is missing; optional ones only warn.
 * docs/runbooks/deploy-secrets.md lists every name and how to find it.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** @typedef {{ name: string, kind: 'secret' | 'variable', why: string }} Item */

/** @type {Item[]} */
const COMMON_REQUIRED = [
  { name: 'RENDER_API_KEY', kind: 'secret', why: 'Render API key (Account settings → API keys)' },
  {
    name: 'CLOUDFLARE_API_TOKEN',
    kind: 'secret',
    why: 'Cloudflare token with Pages edit permission',
  },
  {
    name: 'RENDER_SERVICE_ID',
    kind: 'variable',
    why: 'the API web service id (srv-…, from its dashboard URL)',
  },
  {
    name: 'RENDER_BACKUP_SERVICE_ID',
    kind: 'variable',
    why: 'the backup cron job id (srv-…)',
  },
  { name: 'API_URL', kind: 'variable', why: 'public API origin, e.g. https://api.example.com' },
  { name: 'WEB_URL', kind: 'variable', why: 'public web app origin' },
  { name: 'ADMIN_URL', kind: 'variable', why: 'admin app origin' },
  { name: 'CDN_URL', kind: 'variable', why: 'public photo CDN origin' },
  { name: 'UPLOAD_ORIGIN', kind: 'variable', why: 'R2 upload origin (for the CSP)' },
  { name: 'CLOUDFLARE_ACCOUNT_ID', kind: 'variable', why: 'Cloudflare account id' },
  { name: 'PAGES_PROJECT_WEB', kind: 'variable', why: 'Cloudflare Pages project for web' },
  { name: 'PAGES_PROJECT_ADMIN', kind: 'variable', why: 'Cloudflare Pages project for admin' },
];

/** @type {Item[]} */
const PRODUCTION_REQUIRED = [
  {
    name: 'METRICS_SCRAPE_TOKEN',
    kind: 'secret',
    why: 'the API METRICS_SCRAPE_TOKEN (the 10-minute post-deploy watch reads /internal/metrics)',
  },
];

/** @type {Item[]} */
const OPTIONAL = [
  {
    name: 'RENDER_WORKER_SERVICE_ID',
    kind: 'variable',
    why: 'the worker id; without it the worker is not deployed',
  },
  {
    name: 'SENTRY_AUTH_TOKEN',
    kind: 'secret',
    why: 'source maps are not uploaded without it',
  },
  { name: 'SENTRY_DSN_WEB', kind: 'variable', why: 'web errors are not reported without it' },
  { name: 'SENTRY_DSN_ADMIN', kind: 'variable', why: 'admin errors are not reported without it' },
  {
    name: 'TURNSTILE_SITE_KEY',
    kind: 'variable',
    why: 'the sign-up bot check widget needs it',
  },
];

/**
 * The missing and the merely absent-optional values for one environment.
 * @param {'staging' | 'production'} target
 * @param {Record<string, string | undefined>} env
 * @returns {{ missing: Item[], warnings: Item[] }}
 */
export function checkDeployConfig(target, env) {
  const values = new Map(Object.entries(env));
  const blank = (/** @type {string} */ name) => (values.get(name) ?? '').trim() === '';
  const required = [...COMMON_REQUIRED, ...(target === 'production' ? PRODUCTION_REQUIRED : [])];
  // The landing page is optional; when its project is set, its inputs are required.
  if (!blank('PAGES_PROJECT_LANDING')) {
    required.push(
      {
        name: 'SITE_URL',
        kind: 'variable',
        why: 'landing page origin (PAGES_PROJECT_LANDING is set)',
      },
      {
        name: 'GRIEVANCE_EMAIL',
        kind: 'variable',
        why: 'shown on the landing page (PAGES_PROJECT_LANDING is set)',
      },
    );
  }
  return {
    missing: required.filter((item) => blank(item.name)),
    warnings: OPTIONAL.filter((item) => blank(item.name)),
  };
}

/**
 * The lines to print: GitHub annotations, then a summary.
 * @param {'staging' | 'production'} target
 * @param {{ missing: Item[], warnings: Item[] }} result
 * @returns {string[]}
 */
export function report(target, { missing, warnings }) {
  const where = `GitHub → Settings → Environments → ${target}`;
  const lines = [
    ...missing.map(
      (item) =>
        `::error title=Missing deploy ${item.kind}::${item.name} is not set in the "${target}" environment (${where} → ${item.kind === 'secret' ? 'Environment secrets' : 'Environment variables'}): ${item.why}.`,
    ),
    ...warnings.map(
      (item) =>
        `::warning title=Optional deploy ${item.kind}::${item.name} is not set: ${item.why}.`,
    ),
  ];
  lines.push(
    missing.length > 0
      ? `Deploy stopped: ${missing.length} required value(s) missing in "${target}": ${missing.map((i) => i.name).join(', ')}. See docs/runbooks/deploy-secrets.md.`
      : `Deploy configuration for "${target}" is complete.`,
  );
  return lines;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { env: { type: 'string' } } });
  const target = values.env;
  if (target !== 'staging' && target !== 'production') {
    throw new Error('usage: node scripts/deploy-preflight.js --env staging|production');
  }
  const result = checkDeployConfig(target, process.env);
  process.stdout.write(`${report(target, result).join('\n')}\n`);
  if (result.missing.length > 0) process.exitCode = 1;
}
