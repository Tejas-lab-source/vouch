// @ts-check
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** @param {string} path */
// eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source paths
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('mobile Gossip (Phase 19, static)', () => {
  it('the tab and its settings row are registered behind gossip.v1 only', () => {
    const features = source('../src/app/features.js');
    expect(features).toMatch(/id: 'gossip',\s*flag: 'gossip\.v1'/);
    expect(features).toContain("'settings.rows': [{ id: 'gossip', component: GossipSettings }]");
  });

  it('the route stays thin and the screens never mention an author', () => {
    expect(source('../src/routes/(tabs)/gossip.jsx')).toContain("entry.id === 'gossip'");
    for (const file of [
      '../src/pages/gossip/GossipScreen.jsx',
      '../src/features/gossip/GossipSettings.jsx',
    ]) {
      expect(source(file)).not.toMatch(/author/i);
    }
  });

  it('the consent line is shown from the shared strings and helplines are never hard-coded', () => {
    const screen = source('../src/pages/gossip/GossipScreen.jsx');
    expect(screen).toContain("t('gossip.consent.line')");
    expect(screen).not.toMatch(/\b1800|\btel:|\+91/);
  });
});
