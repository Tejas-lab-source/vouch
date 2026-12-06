// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { createPingLoop, RADAR_PING_MS } from '@vouch/features-core';
import { findProblems, hasBackgroundLocationMode } from '../scripts/check-location-permissions.js';

vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
vi.mock('expo-location', () => ({}));

const { appForeground } = await import('../src/shared/lib/position.js');

/** A fake AppState. */
function fakeAppState() {
  /** @type {Set<(state: string) => void>} */
  const listeners = new Set();
  const state = {
    currentState: 'active',
    addEventListener: (/** @type {'change'} */ _type, /** @type {(s: string) => void} */ fn) => {
      listeners.add(fn);
      return { remove: () => listeners.delete(fn) };
    },
    set(/** @type {string} */ next) {
      state.currentState = next;
      for (const fn of listeners) fn(next);
    },
  };
  return state;
}

describe('mobile foreground source and ping loop', () => {
  it('pauses the ping loop in the background and resumes in the foreground, never faster than the interval', async () => {
    vi.useFakeTimers();
    const app = fakeAppState();
    const source = appForeground(app);
    const sent = /** @type {number[]} */ ([]);
    const loop = createPingLoop({
      readPosition: async () => ({ lat: 0, lng: 0, accuracyM: 10 }),
      send: async () => {
        sent.push(Date.now());
      },
      onError: () => {},
    });
    source.subscribe((foreground) => loop.setForeground(foreground));
    loop.setForeground(source.get());
    loop.setActive(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(sent).toHaveLength(1);
    app.set('background');
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 3);
    expect(sent).toHaveLength(1);
    app.set('active');
    await vi.advanceTimersByTimeAsync(10);
    expect(sent.length).toBeLessThanOrEqual(2);
    await vi.advanceTimersByTimeAsync(RADAR_PING_MS * 2);
    const gaps = sent.slice(1).map((at, i) => at - (sent.at(i) ?? 0));
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(RADAR_PING_MS);
    loop.stop();
    vi.useRealTimers();
  });
});

describe('background location check', () => {
  it('flags always/background location and passes foreground-only', () => {
    expect(findProblems('x', '<key>NSLocationAlwaysUsageDescription</key>')).not.toEqual([]);
    expect(
      findProblems(
        'x',
        '<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION"/>',
      ),
    ).not.toEqual([]);
    expect(
      hasBackgroundLocationMode(
        '<key>UIBackgroundModes</key><array><string>location</string></array>',
      ),
    ).toBe(true);
    expect(
      hasBackgroundLocationMode('{"UIBackgroundModes":["remote-notification","location"]}'),
    ).toBe(true);
    expect(
      hasBackgroundLocationMode(
        '<key>UIBackgroundModes</key><array><string>fetch</string></array>',
      ),
    ).toBe(false);
    expect(findProblems('x', '<key>NSLocationWhenInUseUsageDescription</key>')).toEqual([]);
  });
});
