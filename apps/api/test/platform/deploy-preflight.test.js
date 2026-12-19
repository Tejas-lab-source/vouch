// @ts-check
import { describe, expect, it } from 'vitest';
import { checkDeployConfig, report } from '../../../../scripts/deploy-preflight.js';

const COMPLETE = {
  RENDER_API_KEY: 'rnd_x',
  CLOUDFLARE_API_TOKEN: 'cf',
  RENDER_SERVICE_ID: 'srv-api',
  RENDER_BACKUP_SERVICE_ID: 'srv-backup',
  API_URL: 'https://api.example.com',
  WEB_URL: 'https://app.example.com',
  ADMIN_URL: 'https://admin.example.com',
  CDN_URL: 'https://cdn.example.com',
  UPLOAD_ORIGIN: 'https://r2.example.com',
  CLOUDFLARE_ACCOUNT_ID: 'acc',
  PAGES_PROJECT_WEB: 'web',
  PAGES_PROJECT_ADMIN: 'admin',
};

describe('deploy preflight (Phase 27)', () => {
  it('passes staging with every required value, and only warns about optional ones', () => {
    const result = checkDeployConfig('staging', COMPLETE);
    expect(result.missing).toEqual([]);
    expect(result.warnings.map((w) => w.name)).toContain('SENTRY_AUTH_TOKEN');
    expect(report('staging', result).at(-1)).toBe(
      'Deploy configuration for "staging" is complete.',
    );
  });

  it('names each missing secret and variable, with where to set it', () => {
    const { RENDER_API_KEY: _key, RENDER_SERVICE_ID: _id, ...rest } = COMPLETE;
    const result = checkDeployConfig('staging', { ...rest, API_URL: '  ' });
    expect(result.missing.map((m) => m.name)).toEqual([
      'RENDER_API_KEY',
      'RENDER_SERVICE_ID',
      'API_URL',
    ]);
    const lines = report('staging', result);
    expect(lines[0]).toMatch(
      /^::error title=Missing deploy secret::RENDER_API_KEY is not set in the "staging" environment \(GitHub → Settings → Environments → staging → Environment secrets\)/,
    );
    expect(lines[1]).toContain('Environment variables');
    expect(lines.at(-1)).toBe(
      'Deploy stopped: 3 required value(s) missing in "staging": RENDER_API_KEY, RENDER_SERVICE_ID, API_URL. See docs/runbooks/deploy-secrets.md.',
    );
  });

  it('production also needs the metrics scrape token for the post-deploy watch', () => {
    expect(checkDeployConfig('production', COMPLETE).missing.map((m) => m.name)).toEqual([
      'METRICS_SCRAPE_TOKEN',
    ]);
    expect(
      checkDeployConfig('production', { ...COMPLETE, METRICS_SCRAPE_TOKEN: 't' }).missing,
    ).toEqual([]);
  });

  it('the landing page project makes its inputs required', () => {
    const result = checkDeployConfig('staging', { ...COMPLETE, PAGES_PROJECT_LANDING: 'landing' });
    expect(result.missing.map((m) => m.name)).toEqual(['SITE_URL', 'GRIEVANCE_EMAIL']);
  });
});
