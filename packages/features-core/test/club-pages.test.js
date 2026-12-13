// @ts-check
import { describe, expect, it } from 'vitest';
import {
  CLUB_SORTS,
  clubPageRights,
  clubPageTabs,
  directoryQuery,
  isInviteCode,
} from '../src/index.js';

describe('club pages (Phase 26D)', () => {
  it('directory filters drop empty values and defaults', () => {
    expect(directoryQuery({})).toEqual({});
    expect(directoryQuery({ q: '  ', sort: 'popular', campus: 'mine', recruiting: false })).toEqual(
      {},
    );
    expect(
      directoryQuery({
        q: ' robo ',
        category: 'tech',
        sort: 'new',
        recruiting: true,
        campus: 'all',
      }),
    ).toEqual({ q: 'robo', category: 'tech', sort: 'new', recruiting: 'true', campus: 'all' });
    expect(CLUB_SORTS).toEqual(['popular', 'active', 'new']);
  });

  it('tabs and rights follow my role; only admins manage', () => {
    expect(clubPageTabs(null)).toEqual(['posts', 'events', 'team', 'about']);
    expect(clubPageTabs({ myRole: 'editor' })).not.toContain('manage');
    expect(clubPageTabs({ myRole: 'admin' })).toContain('manage');
    expect(clubPageRights({ myRole: 'editor', status: 'active' })).toEqual({
      post: true,
      pin: false,
      edit: false,
      manage: false,
      claim: false,
    });
    expect(clubPageRights({ myRole: null, status: 'unclaimed' })).toMatchObject({
      post: false,
      claim: true,
    });
    expect(clubPageRights({ myRole: 'admin', status: 'active' })).toMatchObject({
      pin: true,
      edit: true,
      manage: true,
    });
  });

  it('invite codes: 8 letters or digits, an optional hyphen', () => {
    expect(isInviteCode('ABCD-EF23')).toBe(true);
    expect(isInviteCode('abcdef23')).toBe(true);
    expect(isInviteCode('ABCD-EF2')).toBe(false);
    expect(isInviteCode('ABCD EF23')).toBe(false);
  });
});
