// @ts-check
import { createFeatureRegistry, defineClientFeature } from '@vouch/features-core';
import { TextMessage } from '../entities/message/TextMessage.jsx';
import { DiscoverPage } from '../pages/discover/DiscoverPage.jsx';
import { ClubAccessRow } from '../features/club-access/ClubAccessRow.jsx';
import {
  ChatsPage,
  EventsPage,
  EventsSettings,
  FeedPage,
  GameBar,
  GameButton,
  GameCard,
  GameSettings,
  GossipPage,
  GossipSettings,
  MatchesPage,
  ProfilePage,
  RadarLikes,
  PhotoCheckPanel,
  UndoPass,
  LikeItemPicker,
  ChatStarters,
  SharedThings,
  LikedYou,
  OpeningCountdown,
  WaitlistPanel,
  RadarPage,
  RadarSettings,
  SearchPage,
  SearchSettings,
  FreeNowStarters,
  FreeNowTab,
  MeetBar,
  MeetCard,
} from './lazy-pages.jsx';

/**
 * The web app's client features, each registering its home tab; chat also registers the `text`
 * message renderer (`chat.messageRenderers`, keyed by `props.kind`).
 */
export function createWebRegistry() {
  return createFeatureRegistry([
    defineClientFeature({
      id: 'discovery.deck',
      slots: {
        'home.tabs': [
          {
            id: 'discover',
            order: 10,
            component: DiscoverPage,
            props: { path: '/', labelKey: 'home.tabs.discover' },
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
          {
            id: 'feed',
            order: 15,
            component: FeedPage,
            props: { path: '/feed', labelKey: 'home.tabs.feed' },
          },
        ],
        'settings.rows': [{ id: 'club-access', component: ClubAccessRow }],
      },
    }),
    // Phase 33 (Stage 2): the waiting state on Discover while photos are checked.
    defineClientFeature({
      id: 'photo-check',
      flag: 'onboarding.simple.v1',
      slots: { 'discover.waiting': [{ id: 'photo-check', component: PhotoCheckPanel }] },
    }),
    // Phase 33 (Stage 6): the opening countdown (no flag: shown only while an admin has set a
    // future date for the college) and the waitlist after a refused college email.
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
    // Phase 18: Radar, while the `radar.v1` flag is on (it is off in production until the owner says).
    defineClientFeature({
      id: 'radar',
      flag: 'radar.v1',
      slots: {
        'home.tabs': [
          {
            id: 'radar',
            order: 17,
            component: RadarPage,
            props: { path: '/radar', labelKey: 'home.tabs.radar' },
          },
        ],
        'settings.rows': [{ id: 'radar', component: RadarSettings }],
        'matches.sections': [{ id: 'radar-likes', component: RadarLikes }],
      },
    }),
    // Phase 19: Gossip, while the `gossip.v1` flag is on (off by default and in production).
    defineClientFeature({
      id: 'gossip',
      flag: 'gossip.v1',
      slots: {
        'home.tabs': [
          {
            id: 'gossip',
            order: 18,
            component: GossipPage,
            props: { path: '/gossip', labelKey: 'home.tabs.gossip' },
          },
        ],
        'settings.rows': [{ id: 'gossip', component: GossipSettings }],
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
            component: EventsPage,
            props: { path: '/events', labelKey: 'home.tabs.events' },
          },
        ],
        'settings.rows': [{ id: 'events', component: EventsSettings }],
      },
    }),
    // Phase 21: People Search, while the `search.v1` flag is on (off by default and in production).
    defineClientFeature({
      id: 'search',
      flag: 'search.v1',
      slots: {
        'home.tabs': [
          {
            id: 'search',
            order: 19,
            component: SearchPage,
            props: { path: '/search', labelKey: 'home.tabs.search' },
          },
        ],
        'settings.rows': [{ id: 'search', component: SearchSettings }],
      },
    }),
    defineClientFeature({
      id: 'matching.matches',
      slots: {
        'home.tabs': [
          {
            id: 'matches',
            order: 20,
            component: MatchesPage,
            props: { path: '/matches', labelKey: 'home.tabs.matches' },
          },
        ],
      },
    }),
    // Phase 34: Free now's chat opener (the tab itself is inside Discover), while `free_now.v1`
    // is on; and Meet here in a chat, while `meet_here.v1` is on (both off by default).
    defineClientFeature({
      id: 'free-now',
      flag: 'free_now.v1',
      slots: {
        'chat.starters': [{ id: 'free-now-starters', order: 5, component: FreeNowStarters }],
        'discover.tabs': [{ id: 'free-now-tab', component: FreeNowTab }],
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
        'chat.composerActions': [{ id: 'game-open', order: 20, component: GameButton }],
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
            component: ChatsPage,
            props: { path: '/chats', labelKey: 'home.tabs.chats' },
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
            component: ProfilePage,
            props: { path: '/profile', labelKey: 'home.tabs.profile' },
          },
        ],
      },
    }),
  ]);
}
