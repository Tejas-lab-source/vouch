// @ts-check
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { PositionError } from '@vouch/features-core';

/**
 * One position fix for Radar. FOREGROUND location only: this app never asks for "always" or
 * background location (a CI check keeps it that way). The result goes straight to the radar
 * calls; it is never stored, logged or put in a cache.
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
