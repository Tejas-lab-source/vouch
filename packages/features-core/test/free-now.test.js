// @ts-check
import { en } from '@vouch/i18n/all-english';
import { describe, expect, it } from 'vitest';
import {
  freeNowScreen,
  freeNowStarterKeys,
  MEET_STATUS_KEY,
  MEET_TIME_KEY,
  meetStage,
  minutesLeft,
  nextMeetStatus,
} from '../src/index.js';

const keys = new Set(Object.keys(en));

describe('Free now helpers (Phase 34)', () => {
  it('picks the screen from the server answer, never from a location', () => {
    const now = Date.parse('2027-01-02T10:00:00Z');
    expect(freeNowScreen({ isLoading: true })).toBe('loading');
    expect(freeNowScreen({}, { online: false })).toBe('offline');
    expect(freeNowScreen({ isError: true, error: { code: 'INTERNAL' } })).toBe('error');
    expect(freeNowScreen({ isError: true, error: { code: 'FEATURE_DISABLED' } })).toBe('disabled');
    expect(freeNowScreen({ isError: true, error: { code: 'CAMPUS_REQUIRED' } })).toBe('campus');
    const base = { me: null, people: [], waves: [] };
    expect(freeNowScreen({ data: { ...base, state: 'not_free' } }, { now })).toBe('not_free');
    const me = { activity: 'chai', audience: 'everyone', endsAt: '2027-01-02T10:30:00Z' };
    expect(freeNowScreen({ data: { ...base, me, state: 'quiet' } }, { now })).toBe('quiet');
    expect(freeNowScreen({ data: { ...base, me, state: 'list' } }, { now })).toBe('list');
    // The hour ran out while the screen was open: expired, without asking the server.
    const late = Date.parse('2027-01-02T10:31:00Z');
    expect(freeNowScreen({ data: { ...base, me, state: 'list' } }, { now: late })).toBe('expired');
  });

  it('counts whole minutes left, never below zero', () => {
    const now = Date.parse('2027-01-02T10:00:00Z');
    expect(minutesLeft('2027-01-02T10:59:30Z', now)).toBe(60);
    expect(minutesLeft('2027-01-02T10:00:10Z', now)).toBe(1);
    expect(minutesLeft('2027-01-02T09:00:00Z', now)).toBe(0);
    expect(minutesLeft(null, now)).toBe(0);
  });

  it('has three ready lines for every activity, all in the catalog', () => {
    for (const a of ['chai', 'food', 'walk', 'study']) {
      const lines = freeNowStarterKeys(a);
      expect(lines).toHaveLength(3);
      for (const k of lines) expect(keys.has(k)).toBe(true);
    }
    expect(freeNowStarterKeys('unknown')).toEqual(freeNowStarterKeys('chai'));
  });

  it('meet stages and the next own status', () => {
    expect(meetStage(null)).toBe('none');
    expect(meetStage({ state: 'asked', askedByMe: true })).toBe('waiting');
    expect(meetStage({ state: 'asked', askedByMe: false })).toBe('asked_me');
    expect(meetStage({ state: 'accepted', myStatus: 'here', theirStatus: 'on_the_way' })).toBe(
      'accepted',
    );
    expect(meetStage({ state: 'accepted', myStatus: 'here', theirStatus: 'here' })).toBe(
      'both_here',
    );
    expect(meetStage({ state: 'expired' })).toBe('closed');
    expect(nextMeetStatus('not_left')).toBe('on_the_way');
    expect(nextMeetStatus('on_the_way')).toBe('here');
    expect(nextMeetStatus('here')).toBeNull();
    for (const k of [...Object.values(MEET_STATUS_KEY), ...Object.values(MEET_TIME_KEY)]) {
      expect(keys.has(k)).toBe(true);
    }
  });

  it('no Free now or Meet here string claims a location or that someone is on campus', () => {
    const text = Object.entries(en)
      .filter(([k]) => k.startsWith('freeNow.') || k.startsWith('meet.'))
      .map(([, v]) => v)
      .join('\n');
    expect(text).not.toMatch(/nearby|near you|\bkm\b|metres|meters|distance|on campus now/i);
  });
});
