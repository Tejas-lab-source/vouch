// @ts-check
import * as Location from 'expo-location';

/**
 * Phase 29 (ADR 0133): starting and stopping Radar's background location updates. The task
 * itself is defined in `src/app/radar-task.js` (module scope, first import of the root layout).
 */
export const RADAR_TASK = 'vouch.radar.location';

/** What the OS is asked for: about a minute, or 50 m of movement, whichever comes later. */
const UPDATES = /** @type {const} */ ({
  accuracy: Location.Accuracy.Balanced,
  timeInterval: 60_000,
  distanceInterval: 50,
  deferredUpdatesInterval: 60_000,
  // iOS: keep updates coming while the person sits still in a lecture (ADR 0133).
  pausesUpdatesAutomatically: false,
  activityType: Location.ActivityType.Other,
  showsBackgroundLocationIndicator: true,
  // Android: the visible, ongoing notification that the OS requires (owner decision D8).
  foregroundService: {
    notificationTitle: 'Radar is on',
    notificationBody: 'Vouch shares a rough area while Radar is on. Open Vouch to turn it off.',
    killServiceOnDestroy: false,
  },
});

/** Stops background updates if they are running. Safe to call any time. */
export async function stopRadarBackground() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RADAR_TASK)) {
      await Location.stopLocationUpdatesAsync(RADAR_TASK);
    }
  } catch {
    // Not registered: nothing to stop.
  }
}

/**
 * Starts background updates (the caller has the "always" permission). A no-op while running.
 * @returns {Promise<boolean>} whether updates are running
 */
export async function startRadarBackground() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RADAR_TASK)) return true;
    await Location.startLocationUpdatesAsync(RADAR_TASK, UPDATES);
    return true;
  } catch {
    return false;
  }
}
