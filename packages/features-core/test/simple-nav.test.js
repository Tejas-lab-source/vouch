// @ts-check
import { describe, expect, it } from 'vitest';
import { freshMatches, visibleTabs } from '../src/simple/nav.js';

const tabs = ['discover', 'feed', 'matches', 'chats', 'profile'].map((id) => ({ id }));

describe('Phase 33 Stage 4: three tabs (nav.simple.v1)', () => {
  it('flag off: every tab, unchanged', () => {
    expect(visibleTabs(tabs, false).map((tab) => tab.id)).toEqual(tabs.map((tab) => tab.id));
  });

  it('flag on: Matches folds into Chats; other tabs still follow their own flags', () => {
    expect(visibleTabs(tabs, true).map((tab) => tab.id)).toEqual([
      'discover',
      'feed',
      'chats',
      'profile',
    ]);
    const basic = tabs.filter((tab) => tab.id !== 'feed');
    expect(visibleTabs(basic, true).map((tab) => tab.id)).toEqual(['discover', 'chats', 'profile']);
    expect(visibleTabs([{ id: 'index' }, { id: 'matches' }], true)).toEqual([{ id: 'index' }]);
  });

  it('new matches: no message yet in either direction, at most ten', () => {
    const matches = Array.from({ length: 14 }, (_, i) => ({
      matchId: `m${i}`,
      conversationId: i === 0 ? 'c0' : null,
    }));
    const conversations = [{ conversationId: 'c0', lastMessage: { body: 'hi' } }];
    const fresh = freshMatches(matches, conversations);
    expect(fresh).toHaveLength(10);
    expect(fresh.at(0)?.matchId).toBe('m1');
  });
});
