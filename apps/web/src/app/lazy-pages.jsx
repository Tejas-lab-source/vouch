// @ts-check
import { Skeleton } from '@vouch/ui-web';
import { lazy, Suspense, useState } from 'react';

/**
 * Each feature's strings, as their own chunk (`@vouch/i18n/<feature>` registers them on import).
 * Static `import()` calls, so the bundler splits each one.
 */
const STRINGS = {
  radar: () => import('@vouch/i18n/radar'),
  gossip: () => import('@vouch/i18n/gossip'),
  search: () => import('@vouch/i18n/search'),
  events: () => import('@vouch/i18n/events'),
  games: () => import('@vouch/i18n/games'),
  college: () => import('@vouch/i18n/college'),
  face: () => import('@vouch/i18n/face'),
  // Phase 33: strings of the simpler sign-up, profile, chat and launch screens.
  simple: () => import('@vouch/i18n/simple'),
  // Phase 34: Free now and Meet here.
  freeNow: () => import('@vouch/i18n/free-now'),
};

/**
 * A loader that registers the named features' strings before the module it loads can render.
 * @param {Array<keyof typeof STRINGS>} features @param {() => Promise<any>} load
 */
function withStrings(features, load) {
  return async () => {
    const [module] = await Promise.all([
      load(),
      ...features.map((f) => new Map(Object.entries(STRINGS)).get(f)?.()),
    ]);
    return module;
  };
}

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

/**
 * A lazily loaded piece of a page (a settings row, a chat game part): its own chunk, rendered as
 * nothing until it arrives, so feature code and strings stay out of the first download.
 * @param {() => Promise<any>} load @param {string} name
 */
function part(load, name) {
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
    // Phase 34: the path is chosen once per mount. Switching from the Suspense path to the
    // loaded component on a later render would remount it and drop its state (an open dialog).
    const [ready] = useState(() => Loaded !== null);
    if (ready && Loaded) return <Loaded {...props} />;
    return (
      <Suspense fallback={null}>
        <Component {...props} />
      </Suspense>
    );
  };
  return Object.assign(Lazy, { preload });
}

export const ChatsPage = page(
  withStrings(['simple'], () => import('../pages/chats/ChatsPage.jsx')),
  'ChatsPage',
);
// Phase 33: the Profile and Matches tabs load as their own chunks (bundle headroom).
export const ProfilePage = page(
  withStrings(['simple'], () => import('../pages/profile/ProfilePage.jsx')),
  'ProfilePage',
);
export const MatchesPage = page(
  withStrings(['simple'], () => import('../pages/matches/MatchesPage.jsx')),
  'MatchesPage',
);
export const ChatPage = page(
  withStrings(['simple'], () => import('../pages/chat/ChatPage.jsx')),
  'ChatPage',
);
export const OnboardingPage = page(
  // The last screen shows the discoverability choice, in the search strings.
  withStrings(['search', 'simple'], () => import('../pages/onboarding/OnboardingPage.jsx')),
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
// Phase 30: the verification pages carry the face sign-up strings (camera help, phone link).
export const FaceLinkPage = page(
  withStrings(['face'], () => import('../pages/verify/FaceLinkPage.jsx')),
  'FaceLinkPage',
);
export const VerifyPage = page(
  withStrings(['face'], () => import('../pages/verify/VerifyPage.jsx')),
  'VerifyPage',
);

export const VerifyRequestPage = page(
  withStrings(['face'], () => import('../pages/verify/VerifyRequestPage.jsx')),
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
export const FeedPage = page(
  withStrings(['events', 'gossip'], () => import('../pages/feed/FeedPage.jsx')),
  'FeedPage',
);
export const PostPage = page(() => import('../pages/feed/PostPage.jsx'), 'PostPage');
export const SavedPage = page(() => import('../pages/feed/SavedPage.jsx'), 'SavedPage');
export const ClubPage = page(
  withStrings(['college', 'events'], () => import('../pages/club/ClubPage.jsx')),
  'ClubPage',
);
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
export const PREFETCH_ON_IDLE = [ChatsPage, ChatPage, OnboardingPage, ProfilePage, MatchesPage];

// Phase 19: Gossip (its own chunk; the tab shows only while `gossip.v1` is on).
export const GossipPage = page(
  withStrings(['gossip'], () => import('../pages/gossip/GossipPage.jsx')),
  'GossipPage',
);

// Phase 18: Radar (its own chunk; the tab shows only while `radar.v1` is on).
export const RadarPage = page(
  withStrings(['radar'], () => import('../pages/radar/RadarPage.jsx')),
  'RadarPage',
);

// Phase 21: People Search (its own chunk; the tab shows only while `search.v1` is on).
export const SearchPage = page(
  withStrings(['search'], () => import('../pages/search/SearchPage.jsx')),
  'SearchPage',
);

// Phase 23: Events (its own chunk; the tab shows only while `events.v1` is on).
export const EventsPage = page(
  withStrings(['events'], () => import('../pages/events/EventsPage.jsx')),
  'EventsPage',
);

// Phase 26: the College Hub (its own chunk; it embeds the events and gossip lists).
export const CollegeHubPage = page(
  withStrings(['college', 'events', 'gossip'], () => import('../pages/college/CollegeHubPage.jsx')),
  'CollegeHubPage',
);

// Feature parts outside their own pages (settings rows, chat games): lazy too, so the first
// download carries no Radar, Gossip, Search, Events or Games code or strings.
export const EventsSettings = part(
  withStrings(['events'], () => import('../features/events/EventsSettings.jsx')),
  'EventsSettings',
);
// Phase 29: Radar's Incoming Likes, a section of Matches (only while `radar.v1` is on).
export const RadarLikes = part(
  withStrings(['radar'], () => import('../widgets/radar/RadarLikes.jsx')),
  'RadarLikes',
);
export const RadarSettings = part(
  withStrings(['radar'], () => import('../features/radar/RadarSettings.jsx')),
  'RadarSettings',
);
export const GossipSettings = part(
  withStrings(['gossip'], () => import('../features/gossip/GossipSettings.jsx')),
  'GossipSettings',
);
export const SearchSettings = part(
  withStrings(['search'], () => import('../features/search/SearchSettings.jsx')),
  'SearchSettings',
);
export const GameSettings = part(
  withStrings(['games'], () => import('../features/games/GameSettings.jsx')),
  'GameSettings',
);
export const GameBar = part(
  withStrings(['games'], () => import('../features/games/GameBar.jsx')),
  'GameBar',
);
export const GameButton = part(
  withStrings(['games'], () => import('../features/games/GameButton.jsx')),
  'GameButton',
);
export const GameCard = part(
  withStrings(['games'], () => import('../features/games/GameCard.jsx')),
  'GameCard',
);
// Phase 33 (Stage 2): Discover while photos are being checked (onboarding.simple.v1).
export const PhotoCheckPanel = part(
  withStrings(['simple'], () => import('../widgets/photo-check/PhotoCheck.jsx')),
  'PhotoCheckPanel',
);

/** Phase 33 (Stage 5): the easier-to-talk parts, each behind its own flag. */
export const UndoPass = part(
  withStrings(['simple'], () => import('../features/simple-talk/UndoPass.jsx')),
  'UndoPass',
);
export const LikeItemPicker = part(
  withStrings(['simple'], () => import('../features/simple-talk/LikeItemPicker.jsx')),
  'LikeItemPicker',
);
export const ChatStarters = part(
  withStrings(['simple'], () => import('../features/simple-talk/ChatStarters.jsx')),
  'ChatStarters',
);
export const SharedThings = part(
  withStrings(['simple'], () => import('../features/simple-talk/SharedThings.jsx')),
  'SharedThings',
);
export const LikedYou = part(
  withStrings(['simple'], () => import('../features/simple-talk/LikedYou.jsx')),
  'LikedYou',
);

// Phase 33 (Stage 6): the college opening countdown and the waitlist (with the `simple` strings).
export const OpeningCountdown = part(
  withStrings(['simple'], () => import('../features/launch/Opening.jsx')),
  'OpeningCountdown',
);
export const WaitlistPanel = part(
  withStrings(['simple'], () => import('../features/launch/Waitlist.jsx')),
  'WaitlistPanel',
);

// Phase 34: Free now (a tab inside Discover) and Meet here (in a chat), each behind its flag.
export const FreeNowTab = part(
  withStrings(['freeNow', 'simple'], () => import('../features/free-now/FreeNow.jsx')),
  'FreeNowTab',
);
export const FreeNowStarters = part(
  withStrings(['freeNow'], () => import('../features/free-now/FreeNowStarters.jsx')),
  'FreeNowStarters',
);
export const MeetBar = part(
  withStrings(['freeNow'], () => import('../features/meet-here/MeetHere.jsx')),
  'MeetBar',
);
export const MeetCard = part(
  withStrings(['freeNow'], () => import('../features/meet-here/MeetHere.jsx')),
  'MeetCard',
);
