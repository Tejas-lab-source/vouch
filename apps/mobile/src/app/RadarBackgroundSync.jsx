// @ts-check
import { useRadarEnabled, useRadarPresence } from '@vouch/features-core';
import { Platform } from 'react-native';
import { useRadarBackground } from '../features/radar/useRadarBackground.js';

/**
 * Signed-in only (Phase 29, ADR 0133): on every app start and while the app is open, the phone's
 * background updates follow Radar ON on the server. Off elsewhere, past 12 hours, restricted or
 * the flag turned off: the task stops. On and "always" allowed: the task runs.
 */
export function RadarBackgroundSync() {
  const enabled = useRadarEnabled();
  const presence = useRadarPresence({ enabled: enabled && Platform.OS !== 'web' });
  /** @type {boolean | undefined} */
  let on;
  if (!enabled) on = false;
  else if (presence.data) on = presence.data.on;
  useRadarBackground(Platform.OS === 'web' ? undefined : on);
  return null;
}
