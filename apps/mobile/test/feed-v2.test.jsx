// @ts-check
import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppServicesProvider, createFeatureRegistry } from '@vouch/features-core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Host stubs: the cards' own logic, strings and privacy are under test, not React Native.
vi.mock('react-native', async () => {
  const React = await import('react');
  const host =
    (/** @type {string} */ tag) =>
    (/** @type {any} */ { children, accessibilityLabel, accessibilityRole, accessibilityState }) =>
      React.createElement(
        tag,
        {
          'aria-label': accessibilityLabel,
          'data-role': accessibilityRole,
          'aria-pressed': accessibilityState?.selected,
          'aria-disabled': accessibilityState?.disabled,
        },
        children,
      );
  return {
    View: host('div'),
    Pressable: host('button'),
    ScrollView: host('div'),
    FlatList: () => null,
    Modal: host('dialog'),
    Share: { share: async () => {} },
    Image: () => React.createElement('img'),
    AccessibilityInfo: { isReduceMotionEnabled: async () => false },
  };
});
vi.mock('expo-router', () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }) }));
vi.mock('expo-image', async () => {
  const React = await import('react');
  return { Image: () => React.createElement('img') };
});
vi.mock('../src/shared/config/index.js', () => ({ WEB_URL: 'https://vouch.example' }));
vi.mock('../src/features/content-report/ReportContentSheet.jsx', () => ({
  ReportContentSheet: () => null,
}));
vi.mock('@vouch/ui-native', async () => {
  const React = await import('react');
  const text = (/** @type {any} */ { children }) => React.createElement('span', null, children);
  const wrap = (/** @type {any} */ { children }) => React.createElement('div', null, children);
  return {
    Text: text,
    Badge: text,
    Button: (/** @type {any} */ { title, accessibilityLabel, selected, locked }) =>
      React.createElement(
        'button',
        {
          'aria-label': accessibilityLabel ?? title,
          'aria-pressed': selected,
          'aria-disabled': locked,
        },
        title,
      ),
    Icon: () => null,
    Bell: () => null,
    Bookmark: () => null,
    Heart: () => null,
    EllipsisVertical: () => null,
    icons: new Proxy({}, { get: () => () => null }),
    Share2: () => null,
    ActionBar: (/** @type {any} */ { children, end }) =>
      React.createElement('div', null, children, end),
    AvatarDotStack: (/** @type {any} */ { count, label }) =>
      count > 0 ? React.createElement('span', null, label) : null,
    Burst: () => null,
    Carousel: (/** @type {any} */ { label }) =>
      React.createElement('figure', { 'aria-label': label }),
    DateBadge: (/** @type {any} */ { date }) => React.createElement('time', null, date),
    GradientTextCard: wrap,
    Sheet: (/** @type {any} */ { open, children }) =>
      open ? React.createElement('section', null, children) : null,
    Toast: (/** @type {any} */ { message }) => React.createElement('output', null, message),
    useBurst: (/** @type {() => void} */ action) => ({ burst: false, trigger: action }),
    useDoubleTapGesture: (/** @type {() => void} */ action) => action,
    useTheme: () => ({
      colors: new Proxy({}, { get: () => '#000' }),
      space: [0, 4, 8, 12, 16, 20, 24],
      radius: { card: 8, pill: 99, input: 8 },
    }),
  };
});

const { FeedEventCard, FeedGossipCard, FeedPostCard, FeedItem, actionNotice } =
  await import('../src/widgets/club-post/FeedCards.jsx');

/** @param {string} path */
// eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source paths
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** @param {import('react').ReactNode} children */
const inApp = (children) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AppServicesProvider
        services={/** @type {any} */ ({ client: {}, registry: createFeatureRegistry([]) })}
      >
        {children}
      </AppServicesProvider>
    </QueryClientProvider>,
  );

const club = {
  clubId: 'c1',
  name: 'Robotics',
  category: 'tech',
  collegeName: 'Northfield',
  official: false,
  logo: null,
};
/** @param {Record<string, unknown>} [over] */
const post = (over = {}) => ({
  postId: 'p1',
  club,
  kind: 'update',
  body: 'Lab open late tonight.',
  links: [{ url: 'https://northfield.example.edu/robotics', host: 'northfield.example.edu' }],
  images: [],
  event: null,
  audience: 'college',
  publishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  editedAt: null,
  interestCount: 0,
  interested: false,
  pinned: false,
  ended: false,
  likeCount: 3,
  liked: false,
  saved: false,
  following: false,
  ...over,
});

describe('mobile feed v2 (Phase 25)', () => {
  it('a club post: the club once, the like count, a domain for every link; no person', () => {
    const html = inApp(<FeedPostCard post={post()} type="club_post" pending={false} />);
    expect(html).toContain('Robotics');
    expect(html).toContain('3 likes');
    expect(html).toContain('northfield.example.edu');
    expect(html).toContain('aria-label="More actions for this post"');
    expect(html).toContain('aria-label="Follow Robotics"');
    expect(html.match(/Northfield/g)).toHaveLength(1);
    expect(html).not.toMatch(/author|poster|likedBy/i);
  });

  it('a pending profile sees Like and Follow locked; Save stays open', () => {
    const html = inApp(<FeedPostCard post={post()} type="club_post" pending />);
    expect(html).toMatch(/aria-label="Like"[^>]*aria-disabled="true"/);
    expect(html).toMatch(/aria-label="Follow Robotics"[^>]*aria-disabled="true"/);
    expect(html).toMatch(/aria-label="Save"[^>]*aria-disabled="false"/);
  });

  it('a club event shows Interested and the date badge', () => {
    const event = {
      title: 'Demo day',
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: null,
      venue: 'Lab 2',
      city: null,
      registration: null,
    };
    const html = inApp(
      <FeedPostCard post={post({ kind: 'event', event })} type="club_event" pending={false} />,
    );
    expect(html).toContain('Demo day');
    expect(html).toContain('aria-label="Interested"');
    expect(html).toContain('<time>');
  });

  it('a student event: area and city only, and the join button', () => {
    const html = inApp(
      <FeedEventCard
        event={{
          eventId: 'e1',
          title: 'Chai meetup',
          emoji: '☕',
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          area: 'Sector 62',
          city: 'Noida',
          goingCount: 5,
          cover: null,
        }}
        onOpen={() => {}}
      />,
    );
    expect(html).toContain('Sector 62, Noida');
    expect(html).toContain('Request to join');
    expect(html).toContain('5 going');
    expect(html).not.toMatch(/address|hostId/i);
  });

  it('gossip: Campus Tea and the nickname, never an author; reactions locked when pending', () => {
    const gossip = {
      id: 'g1',
      nickname: 'Night Owl',
      body: 'The library AC finally works.',
      postedAt: new Date().toISOString(),
      reactions: { laugh: 0, fire: 0, wow: 0, coffee: 2, eyes: 0 },
      myReaction: 'coffee',
      mine: false,
    };
    const html = inApp(<FeedGossipCard post={gossip} pending />);
    expect(html).toContain('Campus Tea');
    expect(html).toContain('Night Owl');
    expect(html).toMatch(/aria-label="Coffee: 2"[^>]*aria-pressed="true"[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/author/i);
    // FeedItem picks the card by type.
    expect(
      inApp(
        <FeedItem
          item={{ type: 'gossip', key: 'g:g1', gossip }}
          pending={false}
          onOpenEvent={() => {}}
        />,
      ),
    ).toContain('Night Owl');
  });

  it('errors become hints: pending → complete your profile; rate limit → a gentle note', () => {
    expect(actionNotice({ code: 'PROFILE_INCOMPLETE' }, 'newFeed.pending.like')).toBe(
      'Complete your profile to like posts.',
    );
    expect(actionNotice({ code: 'RATE_LIMITED' }, 'newFeed.pending.like')).not.toBe(
      actionNotice({ code: 'X' }, 'newFeed.pending.like'),
    );
  });

  it('the screen keeps FlatList, uses expo-image and switches on feed.v2 only', () => {
    const screen = source('../src/pages/feed/FeedV2Screen.jsx');
    expect(screen).toContain('<FlatList');
    expect(screen).toContain('onRefresh');
    expect(screen).not.toMatch(/author/i);
    expect(source('../src/widgets/club-post/FeedCards.jsx')).toContain("from 'expo-image'");
    expect(source('../src/pages/feed/FeedScreen.jsx')).toContain(
      'useFeedV2Enabled() ? <FeedV2Screen /> : <ClassicFeed />',
    );
  });
});
