// @ts-check
import { describe, expect, it } from 'vitest';
import {
  CLUB_CATEGORIES,
  CLUB_ROLES,
  CLUB_STATUSES,
  clubSlug,
  followEligibility,
  memberRights,
} from '../../../src/modules/clubs/domain/rules.js';

const user = { collegeId: 'c1', campusId: 'p1' };

describe('club rules (Phase 26C)', () => {
  it('categories, statuses and roles match the spec', () => {
    expect([...CLUB_CATEGORIES]).toEqual([
      'tech',
      'cultural',
      'dance_music',
      'sports',
      'literary',
      'entrepreneurship',
      'social_service',
      'other',
    ]);
    expect([...CLUB_STATUSES]).toEqual(['unclaimed', 'active', 'suspended']);
    expect([...CLUB_ROLES]).toEqual(['admin', 'editor']);
  });

  it('follow: verified students of the club college and campus; college-wide clubs for all campuses', () => {
    const ok = /** @type {const} */ ('ok');
    expect(
      followEligibility({ eligibility: ok, user, club: { collegeId: 'c1', campusId: 'p1' } }),
    ).toBe('ok');
    expect(
      followEligibility({ eligibility: ok, user, club: { collegeId: 'c1', campusId: null } }),
    ).toBe('ok');
    expect(
      followEligibility({ eligibility: ok, user, club: { collegeId: 'c1', campusId: 'p2' } }),
    ).toBe('other_campus');
    expect(
      followEligibility({ eligibility: ok, user, club: { collegeId: 'c2', campusId: null } }),
    ).toBe('other_college');
    expect(
      followEligibility({
        eligibility: ok,
        user: { collegeId: 'c1', campusId: null },
        club: { collegeId: 'c1', campusId: 'p1' },
      }),
    ).toBe('other_campus');
    expect(
      followEligibility({ eligibility: ok, user, club: { collegeId: null, official: true } }),
    ).toBe('ok');
  });

  it('follow: not verified or past graduation is refused first, even for the official club', () => {
    for (const eligibility of /** @type {const} */ (['not_active', 'graduation_lapsed'])) {
      expect(
        followEligibility({ eligibility, user, club: { collegeId: 'c1', campusId: 'p1' } }),
      ).toBe(eligibility);
      expect(
        followEligibility({ eligibility, user, club: { collegeId: null, official: true } }),
      ).toBe(eligibility);
    }
  });

  it('member rights: editors post and edit their own posts; admins also pin, edit, delete and manage', () => {
    expect(memberRights('editor')).toEqual({
      post: true,
      editOwnPosts: true,
      deleteAnyPost: false,
      pin: false,
      editPage: false,
      manageMembers: false,
    });
    expect(Object.values(memberRights('admin')).every(Boolean)).toBe(true);
    expect(Object.values(memberRights(null)).some(Boolean)).toBe(false);
  });

  it('slugs match the database rule', () => {
    expect(clubSlug('Nritya Dance Crew')).toBe('nritya-dance-crew');
    expect(clubSlug('Footlights!')).toBe('footlights');
    expect(clubSlug('  ROBOTICS!! ')).toBe('robotics');
    expect(clubSlug('नृत्य')).toBe('club');
    expect(clubSlug(`${'a'.repeat(49)} b`)).toBe('a'.repeat(49));
  });
});
