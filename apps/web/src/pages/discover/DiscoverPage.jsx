// @ts-check
import { Slot, useFlags, useMyProfile, useOpening } from '@vouch/features-core';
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
  // Phase 33 (onboarding.simple.v1): setup is finished but the photos are still being checked:
  // a clear waiting state with example cards instead of the deck (which needs an active profile).
  const me = profile.data;
  const waitingForPhotos =
    flags['onboarding.simple.v1'] === true &&
    Boolean(me?.onboarding?.completedAt) &&
    me?.status === 'pending';
  // Phase 33 (Stage 6): the college has not opened yet: a countdown instead of the deck.
  const { opensAt } = useOpening();
  const showDeck =
    !opensAt &&
    !waitingForPhotos &&
    !(flags['onboarding.v2'] === true && status && status !== 'active');
  return (
    <div className="w-page">
      <h1 className="v-visually-hidden">{t('deck.title')}</h1>
      {opensAt ? <Slot name="discover.opening" /> : null}
      {waitingForPhotos && me ? (
        <Slot name="discover.waiting" render={(item) => <item.component profile={me} />} />
      ) : null}
      {flags['onboarding.v2'] === true && !waitingForPhotos ? <ProfileStatusCard /> : null}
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
