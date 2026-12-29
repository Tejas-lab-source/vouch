// @ts-check
import { useFlags, useMyProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { FaceAccountsNotice } from '../../features/college-privacy/VerifiedOnlySetting.jsx';
import { DiscoverHeader } from '../../features/discovery-settings/DiscoverHeader.jsx';
import { PrivacyPrompt } from '../../features/profile-privacy/ProfilePrivacy.jsx';
import {
  ActivationScreen,
  ProfileStatusCard,
} from '../../features/profile-status/ProfileStatus.jsx';
import { DeckWidget } from '../../widgets/deck/DeckWidget.jsx';

export function DiscoverPage() {
  const flags = useFlags();
  const profile = useMyProfile();
  const status = profile.data?.profileState?.status;
  // Phase 24 (D6): a pending profile sees its completion hub here instead of the deck.
  const showDeck = !(flags['onboarding.v2'] === true && status && status !== 'active');
  return (
    <div className="w-page">
      <h1 className="v-visually-hidden">{t('deck.title')}</h1>
      {flags['onboarding.v2'] === true ? <ProfileStatusCard /> : null}
      {flags['onboarding.v2'] === true ? <ActivationScreen /> : null}
      {showDeck ? (
        <>
          <DiscoverHeader />
          <FaceAccountsNotice />
          <PrivacyPrompt />
          <DeckWidget />
        </>
      ) : null}
    </div>
  );
}
