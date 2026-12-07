// @ts-check
import { PrivacyPrompt } from '../../features/profile-privacy/ProfilePrivacy.jsx';
import { SafetyNotices } from '../../features/safety-notices/SafetyNotices.jsx';
import { useScreenshotProtection } from '../../shared/lib/screen-capture.js';
import { ScreenshotWarning } from '../../shared/ui/ScreenshotWarning.jsx';
import { DeckWidget } from '../../widgets/deck/DeckWidget.jsx';

/**
 * Discover: the deck of profiles (Phase 15A: no screenshots of others' profiles on Android; a
 * warning after one on iOS).
 */
export function DiscoverScreen() {
  const screenshot = useScreenshotProtection('profile');
  return (
    <>
      <ScreenshotWarning {...screenshot} />
      <SafetyNotices />
      <PrivacyPrompt />
      <DeckWidget />
    </>
  );
}
