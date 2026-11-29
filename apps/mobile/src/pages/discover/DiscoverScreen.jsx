// @ts-check
import { SafetyNotices } from '../../features/safety-notices/SafetyNotices.jsx';
import { useScreenshotProtection } from '../../shared/lib/screen-capture.js';
import { DeckWidget } from '../../widgets/deck/DeckWidget.jsx';

/** Discover: the deck of profiles (no screenshots of others' profiles, Phase 15A). */
export function DiscoverScreen() {
  useScreenshotProtection('profile');
  return (
    <>
      <SafetyNotices />
      <DeckWidget />
    </>
  );
}
