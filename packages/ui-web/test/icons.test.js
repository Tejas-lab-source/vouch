// @ts-check
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { iconNames } from '@vouch/ui-tokens';
import { describe, expect, it } from 'vitest';
import { icons } from '../src/icons.js';

/** Phase 28D: one Lucide icon per meaning (docs/design/burgundy-paper/ICONS.md), in both kits. */
describe('icon map', () => {
  it('maps every meaning in ui-tokens to a Lucide component', () => {
    expect(Object.keys(icons).sort()).toEqual(Object.keys(iconNames).sort());
    for (const [meaning, Glyph] of Object.entries(icons)) {
      expect(Glyph, meaning).toBeTruthy();
    }
  });

  it('the native kit maps the same meanings to the same icon names', async () => {
    const native = await readFile(join(process.cwd(), '../ui-native/src/icons.js'), 'utf8');
    for (const [meaning, name] of Object.entries(iconNames)) {
      expect(native.includes(`  ${meaning}: ${name},\n`), meaning).toBe(true);
    }
  });
});
