// @ts-check
import { createFeatureRegistry, defineClientFeature } from '@vouch/features-core';
import { DiscoverScreen } from '../pages/discover/DiscoverScreen.jsx';
import { TextMessage } from '../entities/message/TextMessage.jsx';
import { ChatsScreen } from '../pages/chats/ChatsScreen.jsx';
import { ClubAccessRow } from '../features/club-access/ClubAccessRow.jsx';
import { FeedScreen } from '../pages/feed/FeedScreen.jsx';
import { MatchesScreen } from '../pages/matches/MatchesScreen.jsx';
import { GossipSettings } from '../features/gossip/GossipSettings.jsx';
import { GossipScreen } from '../pages/gossip/GossipScreen.jsx';
import { RadarSettings } from '../features/radar/RadarSettings.jsx';
import { GameBar } from '../features/games/GameBar.jsx';
import { GameCard } from '../features/games/GameCard.jsx';
import { GameSettings } from '../features/games/GameSettings.jsx';
import { EventsSettings } from '../features/events/EventsSettings.jsx';
import { SearchSettings } from '../features/search/SearchSettings.jsx';
import { EventsScreen } from '../pages/events/EventsScreen.jsx';
import { SearchScreen } from '../pages/search/SearchScreen.jsx';
import { RadarScreen } from '../pages/radar/RadarScreen.jsx';
import { ProfileScreen } from '../pages/profile/ProfileScreen.jsx';
import { UndoPass } from '../features/simple-talk/UndoPass.jsx';
import { LikeItemPicker } from '../features/simple-talk/LikeItemPicker.jsx';
import { ChatStarters } from '../features/simple-talk/ChatStarters.jsx';
import { LikedYou, SharedThings } from '../features/simple-talk/ChatIntro.jsx';
import { OpeningCountdown } from '../features/launch/Opening.jsx';
import { WaitlistPanel } from '../features/launch/Waitlist.jsx';
import { FreeNowStarters } from '../features/free-now/FreeNow.jsx';
import { MeetBar, MeetCard } from '../features/meet-here/MeetHere.jsx';

/**
 * The mobile app's client features, each registering its home tab (the ids are the Expo
 * Router tab routes); chat also registers the `text` message renderer.
 */
export function createMobileRegistry() {
  return createFeatureRegistry([
    // Phase 33 (Stage 6): the opening countdown (shown only while an admin has set a future date)
    // and the waitlist after a refused college email.
    defineClientFeature({
      id: 'launch-opening',
      slots: { 'discover.opening': [{ id: 'opening', component: OpeningCountdown }] },
    }),
    defineClientFeature({
      id: 'launch-waitlist',
      flag: 'launch.waitlist.v1',
      slots: { 'auth.domainNotAllowed': [{ id: 'waitlist', component: WaitlistPanel }] },
    }),
    // Phase 33 (Stage 5): easier to talk, each part behind its own flag (default off).
    defineClientFeature({
      id: 'swipe-undo',
      flag: 'swipe.undo.v1',
      slots: { 'deck.undo': [{ id: 'undo-pass', component: UndoPass }] },
    }),
    defineClientFeature({
      id: 'likes-target',
      flag: 'likes.target.v1',
      slots: {
        'deck.likePicker': [{ id: 'like-item', component: LikeItemPicker }],
        'chat.intro': [{ id: 'liked-you', order: 20, component: LikedYou }],
      },
    }),
    defineClientFeature({
      id: 'chat-starters',
      flag: 'chat.starters.v1',
      slots: {
        'chat.intro': [{ id: 'shared-things', order: 10, component: SharedThings }],
        'chat.starters': [{ id: 'starters', component: ChatStarters }],
      },
    }),
    defineClientFeature({
      id: 'discovery.deck',
      slots: {
        'home.tabs': [
          {
            id: 'index',
            order: 10,
            component: DiscoverScreen,
            props: { labelKey: 'home.tabs.discover' },
          },
        ],
      },
    }),
    // Phase 15B: the club feed, second in the tab bar, while the `club.feed` flag is on (D1).
    defineClientFeature({
      id: 'clubs.feed',
      flag: 'club.feed',
      slots: {
        'home.tabs': [
          { id: 'feed', order: 15, component: FeedScreen, props: { labelKey: 'home.tabs.feed' } },
        ],
        'settings.rows': [{ id: 'club-access', component: ClubAccessRow }],
      },
    }),
    // Phase 18: Radar, while the `radar.v1` flag is on (off in production until the owner says).
    defineClientFeature({
      id: 'radar',
      flag: 'radar.v1',
      slots: {
        'home.tabs': [
          {
            id: 'radar',
            order: 17,
            component: RadarScreen,
            props: { labelKey: 'home.tabs.radar' },
          },
        ],
        'settings.rows': [{ id: 'radar', component: RadarSettings }],
      },
    }),
    // Phase 23: Events, while the `events.v1` flag is on (off by default and in production).
    defineClientFeature({
      id: 'events',
      flag: 'events.v1',
      slots: {
        'home.tabs': [
          {
            id: 'events',
            order: 22,
            component: EventsScreen,
            props: { labelKey: 'home.tabs.events' },
          },
        ],
        'settings.rows': [{ id: 'events', component: EventsSettings }],
      },
    }),
    // Phase 21: People Search, while the `search.v1` flag is on (off in production until the owner says).
    defineClientFeature({
      id: 'search',
      flag: 'search.v1',
      slots: {
        'home.tabs': [
          {
            id: 'search',
            order: 19,
            component: SearchScreen,
            props: { labelKey: 'home.tabs.search' },
          },
        ],
        'settings.rows': [{ id: 'search', component: SearchSettings }],
      },
    }),
    // Phase 19: Gossip, while the `gossip.v1` flag is on (off in production until the owner says).
    defineClientFeature({
      id: 'gossip',
      flag: 'gossip.v1',
      slots: {
        'home.tabs': [
          {
            id: 'gossip',
            order: 18,
            component: GossipScreen,
            props: { labelKey: 'home.tabs.gossip' },
          },
        ],
        'settings.rows': [{ id: 'gossip', component: GossipSettings }],
      },
    }),
    defineClientFeature({
      id: 'matching.matches',
      slots: {
        'home.tabs': [
          {
            id: 'matches',
            order: 20,
            component: MatchesScreen,
            props: { labelKey: 'home.tabs.matches' },
          },
        ],
      },
    }),
    // Phase 34: Free now's chat opener (the tab is inside Discover) while `free_now.v1` is on;
    // Meet here in a chat while `meet_here.v1` is on (both off by default).
    defineClientFeature({
      id: 'free-now',
      flag: 'free_now.v1',
      slots: {
        'chat.starters': [{ id: 'free-now-starters', order: 5, component: FreeNowStarters }],
      },
    }),
    defineClientFeature({
      id: 'meet-here',
      flag: 'meet_here.v1',
      slots: {
        'chat.messageRenderers': [{ id: 'meet', component: MeetCard, props: { kind: 'meet' } }],
        'chat.gameBar': [{ id: 'meet-bar', order: 30, component: MeetBar }],
      },
    }),
    // Phase 22: chat games, while the `chat.games.v1` flag is on (off by default and in production).
    defineClientFeature({
      id: 'chat.games',
      flag: 'chat.games.v1',
      slots: {
        'chat.messageRenderers': [{ id: 'game', component: GameCard, props: { kind: 'game' } }],
        'chat.gameBar': [{ id: 'game-bar', component: GameBar }],
        'settings.rows': [{ id: 'game-settings', component: GameSettings }],
      },
    }),
    defineClientFeature({
      id: 'chat.conversations',
      slots: {
        'chat.messageRenderers': [{ id: 'text', component: TextMessage, props: { kind: 'text' } }],
        'home.tabs': [
          {
            id: 'chats',
            order: 30,
            component: ChatsScreen,
            props: { labelKey: 'home.tabs.chats' },
          },
        ],
      },
    }),
    defineClientFeature({
      id: 'profiles.profile',
      slots: {
        'home.tabs': [
          {
            id: 'profile',
            order: 40,
            component: ProfileScreen,
            props: { labelKey: 'home.tabs.profile' },
          },
        ],
      },
    }),
  ]);
}
