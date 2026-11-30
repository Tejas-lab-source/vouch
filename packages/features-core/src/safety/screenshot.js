// @ts-check
import { useEffect, useRef, useState } from 'react';

/**
 * A listener for screenshots: calls `onScreenshot` each time one is taken and returns a
 * function that removes the listener. Mobile passes expo-screen-capture's listener on iOS and
 * null elsewhere (Android blocks screenshots with FLAG_SECURE instead).
 * @typedef {(onScreenshot: () => void) => () => void} ScreenshotSubscribe
 */

/**
 * Phase 15A (owner decision): after a screenshot of a chat, a profile or photos, the person
 * who took it sees a warning that sharing someone's photos or chats without consent can be
 * illegal and may get their account banned. Shown once per visit of the screen (`visit`
 * changes each time the screen is opened or comes back into focus). Nothing is sent anywhere:
 * the other person is not told, and the server never hears of the screenshot.
 * @param {{ subscribe: ScreenshotSubscribe | null, visit: number }} options
 * @returns {{ visible: boolean, dismiss: () => void }}
 */
export function useScreenshotWarning({ subscribe, visit }) {
  const [visible, setVisible] = useState(false);
  const shownThisVisit = useRef(false);
  // A new visit may show the warning again.
  useEffect(() => {
    shownThisVisit.current = false;
    setVisible(false);
  }, [visit]);
  useEffect(() => {
    if (!subscribe) return undefined;
    return subscribe(() => {
      if (shownThisVisit.current) return;
      shownThisVisit.current = true;
      setVisible(true);
    });
  }, [subscribe]);
  return { visible, dismiss: () => setVisible(false) };
}
