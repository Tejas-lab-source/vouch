// @ts-check
import { Slot, useFlags, useMyProfile, useOpening } from '@vouch/features-core';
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
import { FeedTabs } from '@vouch/ui-native';
import { t } from '@vouch/i18n';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FreeNowTab } from '../../features/free-now/FreeNow.jsx';
import { CampusChoices } from '../../features/campus/CampusChoices.jsx';
import { PhotoCheckPanel } from '../../widgets/photo-check/PhotoCheck.jsx';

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
  // Phase 33 (onboarding.simple.v1): setup finished, photos still being checked.
  const me = profile.data;
  const waitingForPhotos =
    flags['onboarding.simple.v1'] === true &&
    Boolean(me?.onboarding?.completedAt) &&
    me?.status === 'pending';
  // Phase 33 (Stage 6): the college has not opened yet: a countdown instead of the deck.
  const { opensAt } = useOpening();
  const showDeck = !opensAt && !waitingForPhotos && !(v2 && status && status !== 'active');
  // Phase 34: "Free now" is a second tab inside Discover while `free_now.v1` is on (Radar is
  // untouched). With the flag off nothing here changes.
  const freeNowOn = flags['free_now.v1'] === true;
  const params = useLocalSearchParams();
  const [tab, setTab] = useState(/** @type {'deck' | 'free'} */ ('deck'));
  useEffect(() => {
    if (params.tab === 'free') setTab('free');
  }, [params.tab]);
  const tabs = freeNowOn ? (
    <FeedTabs
      label={t('deck.title')}
      value={tab}
      tabs={[
        { id: 'deck', label: t('home.tabs.discover') },
        { id: 'free', label: t('discover.tabs.freeNow') },
      ]}
      onChange={(id) => setTab(/** @type {'deck' | 'free'} */ (id))}
    />
  ) : null;
  if (freeNowOn && tab === 'free') {
    return (
      <>
        {tabs}
        <FreeNowTab campusChoices={(props) => <CampusChoices {...props} />} />
      </>
    );
  }
  return (
    <>
      {showDeck ? tabs : null}
      <ScreenshotWarning {...screenshot} />
      <SafetyNotices />
      {opensAt ? <Slot name="discover.opening" /> : null}
      {waitingForPhotos && me ? <PhotoCheckPanel profile={me} /> : null}
      {v2 && !waitingForPhotos ? <ProfileStatusCard /> : null}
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
