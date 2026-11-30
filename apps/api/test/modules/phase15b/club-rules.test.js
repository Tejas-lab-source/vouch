// @ts-check
import { checkFeedLink, checkFeedText } from '@vouch/domain/text-safety';
import { describe, expect, it } from 'vitest';
import {
  accessEligibility,
  addMonths,
  decodeFeedCursor,
  encodeFeedCursor,
  eventEnded,
  normaliseClubName,
  postStatusAfterChecks,
} from '../../../src/modules/clubs/domain/rules.js';

const RULES = { premodPosts: 3, autopublish: true };
const CLEAN = {
  textReview: false,
  imagesPending: false,
  imagesInReview: false,
  imagesRejected: false,
  priorPublished: 3,
  staff: false,
};

describe('club rules (Phase 15B, unit)', () => {
  it('post status: rejected image > review > pending images > staff > first posts > published', () => {
    expect(postStatusAfterChecks(CLEAN, RULES)).toBe('published');
    expect(postStatusAfterChecks({ ...CLEAN, priorPublished: 2 }, RULES)).toBe('in_review');
    expect(postStatusAfterChecks({ ...CLEAN, priorPublished: 0, staff: true }, RULES)).toBe(
      'published',
    );
    expect(postStatusAfterChecks({ ...CLEAN, textReview: true, staff: true }, RULES)).toBe(
      'in_review',
    );
    expect(postStatusAfterChecks({ ...CLEAN, imagesInReview: true }, RULES)).toBe('in_review');
    expect(postStatusAfterChecks({ ...CLEAN, imagesPending: true }, RULES)).toBe('processing');
    expect(postStatusAfterChecks({ ...CLEAN, imagesRejected: true, textReview: true }, RULES)).toBe(
      'rejected',
    );
    expect(postStatusAfterChecks(CLEAN, { ...RULES, autopublish: false })).toBe('in_review');
  });

  it('who may ask for club access', () => {
    expect(accessEligibility({ status: 'active' }, { status: 'current' })).toBe('ok');
    expect(accessEligibility({ status: 'active' }, null)).toBe('ok');
    expect(accessEligibility({ status: 'pending_review' }, null)).toBe('not_active');
    expect(accessEligibility(null, null)).toBe('not_active');
    expect(accessEligibility({ status: 'active' }, { status: 'lapsed' })).toBe('graduation_lapsed');
  });

  it('an event ends at its end, or at its start without one', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const at = (/** @type {string} */ iso) => new Date(iso);
    expect(
      eventEnded({ kind: 'event', startsAt: at('2026-12-10T11:00:00Z'), endsAt: null }, now),
    ).toBe(true);
    expect(
      eventEnded(
        { kind: 'event', startsAt: at('2026-12-10T11:00:00Z'), endsAt: at('2026-12-10T13:00:00Z') },
        now,
      ),
    ).toBe(false);
    expect(eventEnded({ kind: 'update', startsAt: null, endsAt: null }, now)).toBe(false);
    expect(eventEnded({ kind: 'event', startsAt: now, endsAt: null }, now)).toBe(false);
  });

  it('club names compare without case, punctuation and filler words', () => {
    expect(normaliseClubName('The Debate Society!')).toBe(normaliseClubName('debate club'));
    expect(normaliseClubName('Robotics')).not.toBe(normaliseClubName('Rocketry'));
  });

  it('feed cursors round-trip and refuse garbage', () => {
    const c = /** @type {const} */ ({
      section: 'events',
      at: '2026-12-10T12:00:00.000Z',
      id: '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f',
    });
    expect(decodeFeedCursor(encodeFeedCursor(c))).toEqual(c);
    expect(decodeFeedCursor(Buffer.from('pinned|x|y').toString('base64url'))).toBeNull();
    expect(decodeFeedCursor(undefined)).toBeNull();
  });

  it('grants last 12 months to the same day (clamped at month end)', () => {
    expect(addMonths(new Date('2026-01-31T10:00:00Z'), 1).toISOString()).toBe(
      '2026-02-28T10:00:00.000Z',
    );
    expect(addMonths(new Date('2026-12-15T00:00:00Z'), 12).toISOString()).toBe(
      '2027-12-15T00:00:00.000Z',
    );
  });

  it('feed links: https only, no shorteners (built-in plus configured), at most 2', () => {
    expect(checkFeedLink('https://bit.ly/x', { shorteners: ['other.example'] }).ok).toBe(false);
    expect(checkFeedLink('http://example.org').ok).toBe(false);
    expect(checkFeedLink('https://example.org/a').ok).toBe(true);
    expect(checkFeedText('https://a.example https://b.example').errors).toEqual([]);
    expect(checkFeedText('https://a.example https://b.example https://c.example').errors).toContain(
      'too_many_links',
    );
  });
});
