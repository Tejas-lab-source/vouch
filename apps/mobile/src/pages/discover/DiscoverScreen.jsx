// @ts-check
import { useFlags, useMyProfile } from '@vouch/features-core';
import { FaceAccountsNotice } from '../../features/college-privacy/VerifiedOnlySetting.jsx';
import { DiscoverHeader } from '../../features/discovery-settings/DiscoverHeader.jsx';
import { PrivacyPrompt } from '../../features/profile-privacy/ProfilePrivacy.jsx';
import {
  ActivationScreen,
  ProfileStatusCard,
} from '../../features/profile-status/ProfileStatus.jsx';
import { SafetyNotices } from '../../features/safety-notices/SafetyNotices.jsx';
import { useScreenshotProtection } from '../../shared/lib/screen-capture.js';
import { ScreenshotWarning } from '../../shared/ui/ScreenshotWarning.jsx';
import { DeckWidget } from '../../widgets/deck/DeckWidget.jsx';

/**
 * Discover: the deck of profiles (Phase 15A: no screenshots of others' profiles on Android; a
 * warning after one on iOS). Phase 24: the cluster and filter header; with onboarding.v2 a
 * pending profile sees its completion hub instead of the deck (D6).
 */
export function DiscoverScreen() {
  const screenshot = useScreenshotProtection('profile');
  const flags = useFlags();
  const profile = useMyProfile();
  const v2 = flags['onboarding.v2'] === true;
  const status = profile.data?.profileState?.status;
  const showDeck = !(v2 && status && status !== 'active');
  return (
    <>
      <ScreenshotWarning {...screenshot} />
      <SafetyNotices />
      {v2 ? <ProfileStatusCard /> : null}
      {v2 ? <ActivationScreen /> : null}
      {showDeck ? (
        <>
          <DiscoverHeader />
          <FaceAccountsNotice />
          <PrivacyPrompt />
          <DeckWidget />
        </>
      ) : null}
    </>
  );
}
