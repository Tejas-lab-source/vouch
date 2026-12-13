// @ts-check
import { describe, expect, it } from 'vitest';
import {
  CLUB_SORTS,
  claimReady,
  clubPageRights,
  clubPageTabs,
  directoryQuery,
  handoverCandidates,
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

  it('a claim needs a proof photo, a role and the faculty coordinator (stage E)', () => {
    const full = {
      proofUploadId: 'u1',
      roleInClub: 'President',
      coordinatorName: 'Dr. Rao',
      coordinatorEmail: 'rao@college.edu',
    };
    expect(claimReady(full)).toBe(true);
    expect(claimReady({ ...full, proofUploadId: null })).toBe(false);
    expect(claimReady({ ...full, roleInClub: '  ' })).toBe(false);
    expect(claimReady({ ...full, coordinatorEmail: 'rao' })).toBe(false);
  });

  it('only other editors can be nominated to take the club over (stage E)', () => {
    const members = [
      { memberId: 'a', role: 'admin', me: true },
      { memberId: 'b', role: 'editor', me: false },
      { memberId: 'c', role: 'admin', me: false },
    ];
    expect(handoverCandidates(members).map((m) => m.memberId)).toEqual(['b']);
  });
});
