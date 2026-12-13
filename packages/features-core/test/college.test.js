// @ts-check
import { describe, expect, it } from 'vitest';
import { HUB_TABS, visibleHubTabs } from '../src/index.js';

describe('College Hub tabs (Phase 26B)', () => {
  it('shows nothing while college_hub.v1 is off', () => {
    expect(visibleHubTabs({ 'clubs.v1': true, 'events.v1': true })).toEqual([]);
    expect(visibleHubTabs(undefined)).toEqual([]);
  });

  it('shows each tab only while its own feature flag is on, in a fixed order', () => {
    const all = {
      'college_hub.v1': true,
      'clubs.v1': true,
      'events.v1': true,
      'gossip.v1': true,
      'search.v1': true,
    };
    expect(visibleHubTabs(all).map((t) => t.id)).toEqual(['clubs', 'events', 'gossip', 'people']);
    expect(
      visibleHubTabs({ 'college_hub.v1': true, 'gossip.v1': true, 'search.v1': true }).map(
        (t) => t.id,
      ),
    ).toEqual(['gossip', 'people']);
  });

  it('labels every tab with an i18n key', () => {
    for (const tab of HUB_TABS) expect(tab.labelKey).toMatch(/^college\.hub\.tabs\./);
  });
});
