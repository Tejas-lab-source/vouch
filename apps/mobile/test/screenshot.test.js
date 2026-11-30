// @ts-check
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Phase 15A (owner decision), checked on the source (no device here; the device check is in
 * the owner's manual checks): Android keeps FLAG_SECURE, iOS listens for screenshots and warns
 * the person who took it, on the chat, profile and photo screens.
 */
const read = (/** @type {string} */ path) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source paths
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('screenshot protection on mobile', () => {
  const lib = read('shared/lib/screen-capture.js');

  it('keeps FLAG_SECURE (usePreventScreenCapture) and listens for screenshots on iOS only', () => {
    expect(lib).toMatch(/usePreventScreenCapture\(`vouch-\$\{key\}`\)/);
    expect(lib).toMatch(/Platform\.OS === 'ios'\s*\?\s*\(onScreenshot\) =>/);
    expect(lib).toContain('addScreenshotListener(onScreenshot)');
    expect(lib).toContain('subscription.remove()');
    // A new visit each time the screen comes into focus.
    expect(lib).toContain('useFocusEffect');
  });

  it('never tells anyone: no API call from the screenshot path', () => {
    expect(lib).not.toMatch(/@vouch\/api-client|useServices|fetch\(/);
    expect(read('shared/ui/ScreenshotWarning.jsx')).not.toMatch(/@vouch\/api-client|fetch\(/);
  });

  it.each([
    ['pages/chat/ChatScreen.jsx', 'chat'],
    ['pages/discover/DiscoverScreen.jsx', 'profile'],
    ['pages/profile/ProfileScreen.jsx', 'photos'],
  ])('%s shows the warning (%s)', (path, key) => {
    const source = read(path);
    expect(source).toContain(`const screenshot = useScreenshotProtection('${key}');`);
    expect(source).toContain('<ScreenshotWarning {...screenshot} />');
  });

  it('says exactly what the owner asked', async () => {
    const { t } = await import('@vouch/i18n');
    expect(t('safety.screenshotWarning')).toBe(
      "Sharing someone's photos or chats without consent can be illegal and may get your account banned.",
    );
  });
});
