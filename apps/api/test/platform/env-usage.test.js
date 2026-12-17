// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename -- walks the repository's own source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Phase 27, Stage 3: every env var declared in packages/contracts/src/env.js must be read by some
 * code (apps, packages, scripts, the Python trainer). A var that is only declared, or only set in
 * render.yaml / .env.example, is dead config: remove it (and its render/.env.example entries)
 * instead of leaving a switch that does nothing. docs/ops/config-inventory.md lists them all.
 */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const ENV_FILE = join(ROOT, 'packages/contracts/src/env.js');
const SCAN = ['apps', 'packages', 'scripts'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.expo', '__pycache__', 'test', 'e2e']);
const EXT = /\.(js|jsx|mjs|cjs|py)$/;

/** @param {string} dir @returns {string[]} */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return EXT.test(name) && !name.includes('.test.') && path !== ENV_FILE ? [path] : [];
  });
}

describe('env vars (Phase 27, Stage 3)', () => {
  it('every var declared in env.js is read somewhere', () => {
    const declared = [
      ...new Set(
        [...readFileSync(ENV_FILE, 'utf8').matchAll(/^ {4}([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]),
      ),
    ];
    expect(declared.length).toBeGreaterThan(200);
    const words = new Set();
    for (const file of SCAN.flatMap((d) => files(join(ROOT, d)))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/[A-Z][A-Z0-9_]+/g)) words.add(m[0]);
    }
    const unused = declared.filter((key) => !words.has(key));
    expect(unused).toEqual([]);
  });
});
