// @ts-check
import { Slot, useFlags, useMyProfile, useOpening, useSlotItems } from '@vouch/features-core';
import { useSearchParams } from 'react-router';
import { CampusPicker } from '../../features/campus/CampusPicker.jsx';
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
  // Phase 34: "Free now" is a second tab inside Discover while `free_now.v1` is on (beside
  // Radar, which is untouched). With the flag off nothing here changes.
  // The tab comes from the `discover.tabs` slot (registered by the app while the flag is on).
  const FreeNowTab = useSlotItems('discover.tabs')[0]?.component ?? null;
  const freeNowOn = FreeNowTab !== null;
  const [params, setParams] = useSearchParams();
  const tab = freeNowOn && params.get('tab') === 'free' ? 'free' : 'deck';
  if (tab === 'free') {
    return (
      <div className="w-page">
        <DiscoverTabs
          tab={tab}
          onChange={(next) => setParams(next === 'free' ? { tab: 'free' } : {})}
        />
        <FreeNowTab
          campusPicker={(/** @type {any} */ context) => <CampusPicker context={context} />}
        />
      </div>
    );
  }
  return (
    <div className="w-page">
      {freeNowOn && showDeck ? (
        <DiscoverTabs
          tab={tab}
          onChange={(next) => setParams(next === 'free' ? { tab: 'free' } : {})}
        />
      ) : null}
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

/**
 * The two tabs of Discover while Free now is on.
 * @param {{ tab: 'deck' | 'free', onChange: (tab: 'deck' | 'free') => void }} props
 */
function DiscoverTabs({ tab, onChange }) {
  return (
    <div className="w-segmented w-discover-tabs" role="tablist" aria-label={t('deck.title')}>
      {
        /** @type {const} */ (['deck', 'free']).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`w-segmented__item${tab === id ? ' w-discover-tabs__on' : ''}`}
            onClick={() => onChange(id)}
            data-testid={`discover-tab-${id}`}
          >
            {id === 'deck' ? t('home.tabs.discover') : t('discover.tabs.freeNow')}
          </button>
        ))
      }
    </div>
  );
}
