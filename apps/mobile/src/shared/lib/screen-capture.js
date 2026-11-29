// @ts-check
import { usePreventScreenCapture } from 'expo-screen-capture';

/**
 * Phase 15A (owner decision): blocks screenshots and screen recording while a chat, a profile
 * or photos are on screen (Android FLAG_SECURE; on iOS the content is hidden from recordings
 * and the app switcher, since iOS cannot block a screenshot). Other screens are unaffected.
 * @param {'chat' | 'profile' | 'photos'} key
 */
export function useScreenshotProtection(key) {
  usePreventScreenCapture(`vouch-${key}`);
}
