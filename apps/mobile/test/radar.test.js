// @ts-check
import { describe, expect, it, vi } from 'vitest';
import { createPingLoop, RADAR_PING_MS } from '@vouch/features-core';
import {
  checkConfig,
  findProblems,
  hasBackgroundLocationMode,
} from '../scripts/check-location-permissions.js';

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
  it('flags background location that is not set up as intended and passes the intended one (Phase 29)', () => {
    // iOS: a background mode needs the "always" purpose text.
    expect(
      findProblems('x', '<key>UIBackgroundModes</key><array><string>location</string></array>'),
    ).not.toEqual([]);
    // Android: background location needs the visible location foreground service.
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
    expect(
      findProblems(
        'x',
        '<key>UIBackgroundModes</key><array><string>location</string></array><key>NSLocationAlwaysAndWhenInUseUsageDescription</key>',
      ),
    ).toEqual([]);
    expect(findProblems('x', 'ACCESS_BACKGROUND_LOCATION FOREGROUND_SERVICE_LOCATION')).toEqual([]);
  });

  it('the Expo config must turn on exactly the intended options with Radar texts', async () => {
    const intended = {
      locationWhenInUsePermission: 'Radar shows rough bands. It never shows your exact location.',
      locationAlwaysAndWhenInUsePermission: 'With Radar on ... Turn Radar off at any time.',
      isIosBackgroundLocationEnabled: true,
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    };
    const config = (/** @type {any} */ options) => ({
      expo: { plugins: [['expo-location', options]] },
    });
    expect(checkConfig('x', config(intended))).toEqual([]);
    expect(
      checkConfig('x', config({ ...intended, isAndroidForegroundServiceEnabled: false })),
    ).not.toEqual([]);
    expect(
      checkConfig('x', config({ ...intended, locationAlwaysAndWhenInUsePermission: 'Always.' })),
    ).not.toEqual([]);
    expect(checkConfig('x', config({ ...intended, locationAlwaysPermission: 'x' }))).not.toEqual(
      [],
    );
    expect(checkConfig('x', { expo: { plugins: [] } })).not.toEqual([]);
    // The app's real config, in every variant.
    process.env.VOUCH_API_URL ??= 'https://api.example.test';
    process.env.VOUCH_WEB_URL ??= 'https://app.example.test';
    process.env.TURNSTILE_SITE_KEY ??= 'check-only-placeholder';
    const real = (await import('../app.config.js')).default;
    expect(checkConfig('app.config.js', real)).toEqual([]);
  });
});
