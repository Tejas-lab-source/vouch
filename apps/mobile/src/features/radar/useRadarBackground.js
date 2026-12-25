// @ts-check
import { t } from '@vouch/i18n';
import { useCallback, useEffect } from 'react';
import { Alert } from 'react-native';
import {
  backgroundLocationPermission,
  requestBackgroundLocation,
} from '../../shared/lib/position.js';
import { startRadarBackground, stopRadarBackground } from '../../shared/lib/radar-background.js';

/**
 * Phase 29 (ADR 0133): keeps the phone's background updates in step with Radar ON on the
 * server. `on === true` starts them when "always" location is allowed; `on === false` stops them
 * (Radar off here, on another device, past its 12 hours, or restricted). `undefined` (not known
 * yet) changes nothing.
 * @param {boolean | undefined} on
 * @returns {{ askForBackground: () => Promise<'granted' | 'foreground_only' | 'denied'> }}
 */
export function useRadarBackground(on) {
  useEffect(() => {
    if (on === false) void stopRadarBackground();
    if (on === true) {
      void backgroundLocationPermission().then((p) => {
        if (p === 'granted') void startRadarBackground();
      });
    }
  }, [on]);

  /** Right after Radar is turned on: explain, then ask the OS for "always". */
  const askForBackground = useCallback(async () => {
    if ((await backgroundLocationPermission()) === 'granted') {
      await startRadarBackground();
      return /** @type {const} */ ('granted');
    }
    const go = await new Promise((resolve) =>
      Alert.alert(t('radar.background.title'), t('radar.background.body'), [
        { text: t('radar.background.notNow'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('radar.background.allow'), onPress: () => resolve(true) },
      ]),
    );
    if (!go) return /** @type {const} */ ('foreground_only');
    const result = await requestBackgroundLocation();
    if (result === 'granted') await startRadarBackground();
    return result;
  }, []);

  return { askForBackground };
}
