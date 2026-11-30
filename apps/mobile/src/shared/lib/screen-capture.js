// @ts-check
import { useScreenshotWarning } from '@vouch/features-core';
import { addScreenshotListener, usePreventScreenCapture } from 'expo-screen-capture';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

/**
 * iOS only: expo-screen-capture's screenshot listener. Android needs none: FLAG_SECURE blocks
 * the screenshot itself. The listener only tells this screen; nothing is sent to anyone.
 * @type {import('@vouch/features-core').ScreenshotSubscribe | null}
 */
const iosScreenshots =
  Platform.OS === 'ios'
    ? (onScreenshot) => {
        const subscription = addScreenshotListener(onScreenshot);
        return () => subscription.remove();
      }
    : null;

/**
 * Phase 15A (owner decisions): on a chat, a profile or photos,
 * - Android: screenshots and screen recording are blocked (FLAG_SECURE);
 * - iOS (which cannot block a screenshot): the content is hidden from recordings and the app
 *   switcher, and after a screenshot the person who took it sees a warning, once per visit of
 *   the screen. The other person is never told.
 * Other screens are unaffected.
 * @param {'chat' | 'profile' | 'photos'} key
 * @returns {{ visible: boolean, dismiss: () => void }} the warning to render (ScreenshotWarning)
 */
export function useScreenshotProtection(key) {
  usePreventScreenCapture(`vouch-${key}`);
  // Each focus of the screen is a new visit (tab screens stay mounted between visits).
  const [visit, setVisit] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setVisit((v) => v + 1);
    }, []),
  );
  return useScreenshotWarning({ subscribe: iosScreenshots, visit });
}
