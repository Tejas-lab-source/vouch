// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename -- walks the repository's own source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/platform/config.js';
import { FLAG_REGISTRY, flagDefaults } from '../../src/platform/flag-registry.js';
import { testEnv } from './helpers.js';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));

/** @param {string} dir @returns {string[]} */
function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsFiles(path);
    return path.endsWith('.js') ? [path] : [];
  });
}

/** Every flag key the API reads with `isEnabledOr('<key>'`. */
function keysReadInSource() {
  const keys = new Set();
  for (const file of jsFiles(SRC)) {
    for (const m of readFileSync(file, 'utf8').matchAll(/isEnabledOr\(\s*'([^']+)'/g)) {
      keys.add(m[1]);
    }
  }
  return keys;
}

describe('flag registry (Phase 27, Stage 3)', () => {
  it('lists every flag the API reads, and nothing it does not', () => {
    const registered = new Set(FLAG_REGISTRY.map((f) => f.key));
    const read = keysReadInSource();
    expect(read.size).toBeGreaterThan(10);
    expect([...read].filter((k) => !registered.has(k))).toEqual([]);
    expect([...registered].filter((k) => !read.has(k))).toEqual([]);
  });

  it('names env vars that exist in the config schema', () => {
    const config = loadConfig(testEnv());
    for (const flag of FLAG_REGISTRY) {
      if (flag.env)
        expect(typeof config[/** @type {keyof typeof config} */ (flag.env)]).toBe('boolean');
    }
  });

  it('defaults follow the env var, else the fallback', () => {
    const off = flagDefaults(loadConfig(testEnv()));
    // With no env set, every env-backed flag is off except recs.tracking (owner decision D5).
    expect(off['club.feed']).toBe(false);
    expect(off['profile.privacy.v1']).toBe(false);
    expect(off['recs.tracking']).toBe(true);
    expect(off['recs.ranking.v1']).toBe(true);
    expect(off['recs.learning']).toBe(false);
    const on = flagDefaults(
      loadConfig(
        testEnv({
          PROFILE_PRIVACY_ENABLED: 'true',
          FEED_ENABLED: 'true',
          DISCOVERY_CLUSTERS_ENABLED: 'true',
          DISCOVERY_COLLEGE_FILTER_ENABLED: 'true',
          RECS_TRACKING_ENABLED: 'false',
        }),
      ),
    );
    expect(on['profile.privacy.v1']).toBe(true);
    expect(on['club.feed']).toBe(true);
    expect(on['discovery.clusters.v1']).toBe(true);
    expect(on['discovery.college_filter.v1']).toBe(true);
    expect(on['recs.tracking']).toBe(false);
  });
});
