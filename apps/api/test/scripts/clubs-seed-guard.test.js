// @ts-check
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addClubsSeed, removeClubsSeed, seedGuard } from '../../scripts/clubs-dev-seed.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/clubs-dev-seed.js', import.meta.url));
const LOCAL = { host: 'localhost', port: 5432, database: 'vouch' };

/** Runs the CLI with only the given environment (no database is ever reached). @param {string} command @param {Record<string, string>} env */
function cli(command, env) {
  return spawnSync(process.execPath, [SCRIPT, command], {
    env: { PATH: process.env.PATH ?? '', ...env },
    encoding: 'utf8',
    timeout: 20_000,
  });
}

describe('clubs dev seed guard (Phase 26F)', () => {
  it('allows local and private database hosts outside production', () => {
    for (const host of ['localhost', '127.0.0.1', '::1', 'postgres', '172.17.0.1', '10.0.0.5']) {
      expect(seedGuard({}, { ...LOCAL, host })).toBeNull();
    }
  });

  it('refuses NODE_ENV=production, even on localhost', () => {
    expect(seedGuard({ NODE_ENV: 'production' }, LOCAL)).toMatch(/NODE_ENV=production/);
  });

  it('refuses the production database URL and any remote host', () => {
    const prod = 'postgres://app:secret@localhost:5432/vouch';
    expect(seedGuard({ PRODUCTION_DATABASE_URL: prod }, LOCAL)).toMatch(/PRODUCTION_DATABASE_URL/);
    expect(seedGuard({}, { ...LOCAL, host: 'dpg-abc123-a.oregon-postgres.render.com' })).toMatch(
      /only local or private/,
    );
    expect(seedGuard({}, { ...LOCAL, host: '8.8.8.8' })).toMatch(/only local or private/);
    // The developer override trusts one host, but never over the production checks.
    expect(
      seedGuard(
        { CLUBS_SEED_ALLOW_HOST: 'devbox.internal' },
        { ...LOCAL, host: 'devbox.internal' },
      ),
    ).toBeNull();
    expect(
      seedGuard(
        { CLUBS_SEED_ALLOW_HOST: 'devbox.internal', NODE_ENV: 'production' },
        { ...LOCAL, host: 'devbox.internal' },
      ),
    ).not.toBeNull();
  });

  it('add and remove refuse a connection to a remote host before running any query', async () => {
    /** @type {string[]} */ const queries = [];
    const remote = /** @type {any} */ ({
      options: { host: ['db.example.com'], port: [5432], database: 'vouch' },
      begin: () => queries.push('begin'),
    });
    await expect(addClubsSeed(remote)).rejects.toThrow(/only local or private/);
    await expect(removeClubsSeed(remote)).rejects.toThrow(/only local or private/);
    expect(queries).toEqual([]);
  });

  it('the CLI (clubs:seed and clubs:unseed) exits non-zero in production or against production', () => {
    const local = 'postgres://u:p@localhost:5999/vouch';
    for (const command of ['add', 'remove']) {
      const prodEnv = cli(command, { NODE_ENV: 'production', DATABASE_URL: local });
      expect(prodEnv.status).not.toBe(0);
      expect(prodEnv.stderr).toMatch(/NODE_ENV=production/);
      const prodUrl = cli(command, { DATABASE_URL: local, PRODUCTION_DATABASE_URL: local });
      expect(prodUrl.status).not.toBe(0);
      expect(prodUrl.stderr).toMatch(/PRODUCTION_DATABASE_URL/);
      const remote = cli(command, { DATABASE_URL: 'postgres://u:p@db.example.com:5432/vouch' });
      expect(remote.status).not.toBe(0);
      expect(remote.stderr).toMatch(/only local or private/);
    }
  });
});
