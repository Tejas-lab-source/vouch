// @ts-check
import { PositionError } from '@vouch/features-core';

/**
 * The browser's position, for Radar (Phase 18). One reading per call; the result goes straight
 * to the API client and is never stored, logged or put in a cache. Handles the places this goes
 * wrong: an insecure page (the API needs HTTPS, except localhost), a refused permission, a
 * timeout, and Safari, which can leave a dismissed prompt without ever calling back (so we time
 * out ourselves).
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ lat: number, lng: number, accuracyM: number }>}
 */
export function readBrowserPosition({ timeoutMs = 15_000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new PositionError('unavailable'));
      return;
    }
    if (typeof isSecureContext === 'boolean' && !isSecureContext) {
      reject(new PositionError('insecure'));
      return;
    }
    let done = false;
    const finish = (/** @type {() => void} */ fn) => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      fn();
    };
    const guard = setTimeout(
      () => finish(() => reject(new PositionError('unavailable'))),
      timeoutMs + 5000,
    );
    navigator.geolocation.getCurrentPosition(
      (position) =>
        finish(() =>
          resolve({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracyM: position.coords.accuracy,
          }),
        ),
      (error) =>
        finish(() => reject(new PositionError(error.code === 1 ? 'denied' : 'unavailable'))),
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
    );
  });
}

/** What the browser says about the location permission; `unknown` where it cannot say (Safari). */
export async function locationPermission() {
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' });
    return /** @type {'unknown' | 'granted' | 'denied'} */ (
      status?.state === 'granted' ? 'granted' : status?.state === 'denied' ? 'denied' : 'unknown'
    );
  } catch {
    return 'unknown';
  }
}

/** The page's foreground state: visible, and told when it changes. */
export const pageForeground = Object.freeze({
  get: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  /** @param {(visible: boolean) => void} listener */
  subscribe(listener) {
    const onChange = () => listener(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  },
});
