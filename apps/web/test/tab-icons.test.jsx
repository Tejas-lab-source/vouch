// @ts-check
import { describe, expect, it } from 'vitest';
import { createWebRegistry } from '../src/app/features.js';
import { TAB_ICONS } from '../src/widgets/app-shell/AppShell.jsx';

/** Every feature flag the web tabs use, all on, so the flag-gated tabs are listed too. */
const ALL_ON = {
  'club.feed': true,
  'radar.v1': true,
  'gossip.v1': true,
  'events.v1': true,
  'search.v1': true,
  'chat.games.v1': true,
};

describe('navigation tab icons', () => {
  it('gives every home tab an icon, including the flag-gated ones', () => {
    const ids = createWebRegistry()
      .itemsFor('home.tabs', ALL_ON)
      .map((/** @type {{ id: string }} */ tab) => tab.id);
    expect(ids).toEqual(expect.arrayContaining(['search', 'events', 'radar', 'gossip']));
    expect(ids.filter((id) => !TAB_ICONS.has(id))).toEqual([]);
  });
});
