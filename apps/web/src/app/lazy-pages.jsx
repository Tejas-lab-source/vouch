// @ts-check
import { Skeleton } from '@vouch/ui-web';
import { lazy, Suspense } from 'react';

/**
 * Route splitting (Phase 15B, ADR 0047). Pages that are not on the first screen load as their
 * own chunks: settings, verification, the public pages, onboarding, chat and the club feed.
 * Chat and onboarding are also prefetched when the browser is idle right after the first
 * render (owner decision D5), so opening Chats never waits for a download.
 * @param {() => Promise<any>} load @param {string} name
 */
function page(load, name) {
  /** @type {import('react').ComponentType<any> | null} */
  let Loaded = null;
  const preload = async () => {
    const module = await load();
    Loaded = new Map(Object.entries(module)).get(name);
    return module;
  };
  const Component = /** @type {import('react').ComponentType<any>} */ (
    lazy(async () => {
      await preload();
      return { default: /** @type {import('react').ComponentType<any>} */ (Loaded) };
    })
  );
  /** @param {Record<string, unknown>} props */
  const Lazy = (props) => {
    // Already prefetched: render it at once, without suspending (owner decision D5).
    if (Loaded) return <Loaded {...props} />;
    return (
      <Suspense
        fallback={
          <main className="w-page" aria-busy="true">
            <Skeleton height={32} />
          </main>
        }
      >
        <Component {...props} />
      </Suspense>
    );
  };
  return Object.assign(Lazy, { preload });
}

export const ChatsPage = page(() => import('../pages/chats/ChatsPage.jsx'), 'ChatsPage');
export const ChatPage = page(() => import('../pages/chat/ChatPage.jsx'), 'ChatPage');
export const OnboardingPage = page(
  () => import('../pages/onboarding/OnboardingPage.jsx'),
  'OnboardingPage',
);
export const SettingsPage = page(
  () => import('../pages/settings/SettingsPage.jsx'),
  'SettingsPage',
);
export const SafetyCentrePage = page(
  () => import('../pages/settings/SafetyCentrePage.jsx'),
  'SafetyCentrePage',
);
export const PrivacyPage = page(() => import('../pages/settings/PrivacyPage.jsx'), 'PrivacyPage');
export const NotMePage = page(() => import('../pages/security/NotMePage.jsx'), 'NotMePage');
export const FaceLinkPage = page(() => import('../pages/verify/FaceLinkPage.jsx'), 'FaceLinkPage');
export const VerifyPage = page(() => import('../pages/verify/VerifyPage.jsx'), 'VerifyPage');
export const VerifyRequestPage = page(
  () => import('../pages/verify/VerifyRequestPage.jsx'),
  'VerifyRequestPage',
);
export const AppealPage = page(() => import('../pages/appeal/AppealPage.jsx'), 'AppealPage');
export const GrievancePage = page(
  () => import('../pages/grievance/GrievancePage.jsx'),
  'GrievancePage',
);
export const VictimHelpPage = page(
  () => import('../pages/safety-help/VictimHelpPage.jsx'),
  'VictimHelpPage',
);

// Phase 15B: the club feed (its own chunk; the tab shows only while the flag is on).
export const FeedPage = page(() => import('../pages/feed/FeedPage.jsx'), 'FeedPage');
export const PostPage = page(() => import('../pages/feed/PostPage.jsx'), 'PostPage');
export const SavedPage = page(() => import('../pages/feed/SavedPage.jsx'), 'SavedPage');
export const ClubPage = page(() => import('../pages/club/ClubPage.jsx'), 'ClubPage');
export const ClubAccessPage = page(
  () => import('../pages/club-access/ClubAccessPage.jsx'),
  'ClubAccessPage',
);
export const ClubPostingPage = page(
  () => import('../pages/club-posting/ClubPostingPage.jsx'),
  'ClubPostingPage',
);

export const ClubGuidelinesPage = page(
  () => import('../pages/club-guidelines/ClubGuidelinesPage.jsx'),
  'ClubGuidelinesPage',
);

/** What the idle prefetch loads right after the first render (owner decision D5). */
export const PREFETCH_ON_IDLE = [ChatsPage, ChatPage, OnboardingPage];

// Phase 19: Gossip (its own chunk; the tab shows only while `gossip.v1` is on).
export const GossipPage = page(() => import('../pages/gossip/GossipPage.jsx'), 'GossipPage');

// Phase 18: Radar (its own chunk; the tab shows only while `radar.v1` is on).
export const RadarPage = page(() => import('../pages/radar/RadarPage.jsx'), 'RadarPage');

// Phase 21: People Search (its own chunk; the tab shows only while `search.v1` is on).
export const SearchPage = page(() => import('../pages/search/SearchPage.jsx'), 'SearchPage');

// Phase 23: Events (its own chunk; the tab shows only while `events.v1` is on).
export const EventsPage = page(() => import('../pages/events/EventsPage.jsx'), 'EventsPage');
export const EventsSettings = page(
  () => import('../features/events/EventsSettings.jsx'),
  'EventsSettings',
);
