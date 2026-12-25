// @ts-check
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { PositionError } from '@vouch/features-core';

/**
 * One position fix for Radar, while the app is open. The result goes straight to the radar
 * calls; it is never stored, logged or put in a cache. Background location (Phase 29) is asked
 * for separately, only when Radar is turned on (`requestBackgroundLocation`).
 * @returns {Promise<{ lat: number, lng: number, accuracyM: number }>}
 */
export async function readDevicePosition() {
  const asked = await Location.requestForegroundPermissionsAsync();
  if (asked.status !== 'granted') throw new PositionError('denied');
  try {
    const fix = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      lat: fix.coords.latitude,
      lng: fix.coords.longitude,
      accuracyM: fix.coords.accuracy ?? 100_000,
    };
  } catch {
    throw new PositionError('unavailable');
  }
}

/** @returns {Promise<'granted' | 'denied' | 'unknown'>} */
export async function locationPermission() {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.status === 'granted') return 'granted';
    return current.status === 'denied' && !current.canAskAgain ? 'denied' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Foreground source for the ping loop: true while the app is `active`; the loop pauses when it
 * goes to the background or is inactive.
 * @param {{ currentState: string | null | undefined, addEventListener: (type: 'change', listener: (state: string) => void) => { remove: () => void } }} [appState]
 * @returns {{ get: () => boolean, subscribe: (listener: (foreground: boolean) => void) => () => void }}
 */
export function appForeground(appState = AppState) {
  return {
    get: () => appState.currentState === 'active',
    subscribe: (listener) => {
      const sub = appState.addEventListener('change', (state) => listener(state === 'active'));
      return () => sub.remove();
    },
  };
}

export const appStateForeground = appForeground();

/**
 * Phase 29 (ADR 0133): the second step, after "while using the app". The OS shows its own
 * "Allow all the time" / "Always" choice; the caller explains why first. Without it Radar still
 * works while the app is open.
 * @returns {Promise<'granted' | 'foreground_only' | 'denied'>}
 */
export async function requestBackgroundLocation() {
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') return 'denied';
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.status === 'granted' ? 'granted' : 'foreground_only';
  } catch {
    return 'foreground_only';
  }
}

/** @returns {Promise<'granted' | 'foreground_only' | 'denied'>} */
export async function backgroundLocationPermission() {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') return 'denied';
    const bg = await Location.getBackgroundPermissionsAsync();
    return bg.status === 'granted' ? 'granted' : 'foreground_only';
  } catch {
    return 'foreground_only';
  }
}
