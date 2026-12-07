// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename -- walks the repository's own source tree */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULES = new URL('../../../src/modules/', import.meta.url).pathname;

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith('.js') ? [path] : [];
  });
}

/** Files outside `profiles` and `media`, relative to the modules folder. */
const others = walk(MODULES)
  .map((path) => ({ file: relative(MODULES, path), text: readFileSync(path, 'utf8') }))
  .filter(({ file }) => !file.startsWith('profiles/') && !file.startsWith('media/'));

describe('no bypass of profileViewFor (ADR 0083)', () => {
  it('nobody else calls the old viewer-less getCards', () => {
    const hits = others.filter(({ text }) => /\bprofiles\??\.getCards\(/.test(text));
    expect(hits.map((h) => h.file)).toEqual([]);
  });

  it('only staff paths use getStaffCard(s)', () => {
    const allowed = new Set([
      'admin/application/lawful.js',
      'safety/application/grievances.js',
      'safety/application/moderation.js',
    ]);
    const hits = others.filter(({ text }) => /getStaffCards?\b/.test(text)).map((h) => h.file);
    expect(hits.filter((f) => !allowed.has(f) && !f.endsWith('ports.js'))).toEqual([]);
  });

  it('nobody else reads the photo table or builds photo URLs from keys', () => {
    const hits = others
      .filter(({ text }) => /(FROM|JOIN)\s+profiles\.photos/i.test(text))
      .map((h) => h.file);
    expect(hits).toEqual([]);
  });
});
