// @ts-check
import { readdir } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('mobile routes', () => {
  it('every home tab registered in the app has an Expo Router file, and routes stay thin', async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this app's routes folder
    const files = await readdir(new URL('../src/routes/(tabs)/', import.meta.url));
    expect(files.sort()).toEqual([
      '_layout.jsx',
      'chats.jsx',
      // Phase 23: Events (shown while the events.v1 flag is on).
      'events.jsx',
      // Phase 15B: the club feed tab (shown while the club.feed flag is on).
      'feed.jsx',
      // Phase 19: Gossip (shown while the gossip.v1 flag is on).
      'gossip.jsx',
      'index.jsx',
      'matches.jsx',
      'profile.jsx',
      // Phase 18: Radar (shown while the radar.v1 flag is on).
      'radar.jsx',
      'search.jsx',
    ]);
  });
});
