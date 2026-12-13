// @ts-check
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  feedTabs,
  patchPostIn,
  setFollowingIn,
  useFeedTabs,
  useFeedV2,
  useFollowClub,
  useLikePost,
} from '../src/index.js';
import { fakeApi, wrapper } from './support.jsx';

const ID = (/** @type {number} */ n) => `01936f3e-8a4b-7c2d-9e1f-${String(n).padStart(12, '0')}`;
const club = {
  clubId: ID(1),
  name: 'Robotics',
  category: 'tech',
  collegeName: 'N',
  official: false,
  logo: null,
};
/** @param {number} n @param {Partial<any>} [over] */
const post = (n, over = {}) => ({
  postId: ID(100 + n),
  club,
  kind: 'update',
  body: `Post ${n}`,
  links: [],
  images: [],
  event: null,
  audience: 'all',
  publishedAt: '2026-12-01T10:00:00Z',
  editedAt: null,
  interestCount: 0,
  interested: false,
  pinned: false,
  ended: false,
  likeCount: 0,
  liked: false,
  saved: false,
  following: false,
  ...over,
});
/** @param {number} n @param {Partial<any>} [over] */
const item = (n, over = {}) => ({
  type: 'club_post',
  key: `p:${ID(100 + n)}`,
  post: post(n, over),
});

describe('feed v2 helpers (Phase 25)', () => {
  it('keeps the Events tab while the Events list loads (no bounce back to For You)', () => {
    const { result, rerender } = renderHook(
      (/** @type {{ has: boolean }} */ p) =>
        useFeedTabs({ gossip: false, events: false, hasClubEvents: p.has }),
      { initialProps: { has: true } },
    );
    expect(result.current).toContain('events');
    const before = result.current;
    // Switching to Events empties the visible list while it loads.
    rerender({ has: false });
    expect(result.current).toContain('events');
    expect(result.current).toBe(before);
  });

  it('tabs: Gossip only with gossip.v1; Events with events.v1 or club events', () => {
    expect(feedTabs({ gossip: false, events: false })).toEqual(['for_you', 'clubs']);
    expect(feedTabs({ gossip: true, events: false, hasClubEvents: true })).toEqual([
      'for_you',
      'events',
      'clubs',
      'gossip',
    ]);
    expect(feedTabs({ gossip: false, events: true })).toEqual(['for_you', 'events', 'clubs']);
  });

  it('patchPostIn reaches v2 items and highlights stories, and is pure', () => {
    const data = {
      pages: [{ items: [item(1), { type: 'gossip', key: 'g:x', gossip: { id: 'x' } }] }],
      stories: [{ id: 'today', items: [item(1)] }],
    };
    const next = /** @type {any} */ (patchPostIn(data, ID(101), (p) => ({ ...p, liked: true })));
    expect(next.pages[0].items[0].post.liked).toBe(true);
    expect(next.stories[0].items[0].post.liked).toBe(true);
    expect(/** @type {any} */ (data.pages[0]?.items[0])?.post?.liked).toBe(false);
    expect(next.pages[0].items[1]).toBe(data.pages[0]?.items[1]);
    expect(patchPostIn(data, ID(999), (p) => p)).toBe(data);
  });

  it('setFollowingIn marks every post of the club and the club view', () => {
    const view = { clubId: ID(1), muted: true, following: false, followerCount: 4 };
    const data = { a: [post(1), post(2, { club: { ...club, clubId: ID(2) } })], view };
    const next = /** @type {any} */ (setFollowingIn(data, ID(1), true, 5));
    expect(next.a[0].following).toBe(true);
    expect(next.a[1].following).toBe(false);
    expect(next.view).toMatchObject({ following: true, followerCount: 5, muted: false });
  });
});

describe('feed v2 hooks (Phase 25)', () => {
  it('pages one tab with one cursor and drops duplicate keys', async () => {
    const api = fakeApi({
      'GET /v1/feed/v2': (_b, n, url) => {
        expect(url.searchParams.get('tab')).toBe('for_you');
        return n === 0
          ? [200, { items: [item(1), item(2)], nextCursor: 'f1_n_n_n_n_n_n_0_0' }]
          : (expect(url.searchParams.get('cursor')).toBe('f1_n_n_n_n_n_n_0_0'),
            [200, { items: [item(2), item(3)], nextCursor: null }]);
      },
    });
    const { result } = renderHook(() => useFeedV2('for_you'), { wrapper: wrapper(api).Wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(result.current.hasNextPage).toBe(false);
  });

  it('like is optimistic and rolls back when refused (pending profile)', async () => {
    const api = fakeApi({
      'GET /v1/feed/v2': () => [200, { items: [item(1)], nextCursor: null }],
      'POST /v1/feed/posts/:id/like': async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return [409, { error: { code: 'PROFILE_INCOMPLETE', message: 'Complete your profile' } }];
      },
    });
    const { result } = renderHook(() => ({ feed: useFeedV2('for_you'), like: useLikePost() }), {
      wrapper: wrapper(api).Wrapper,
    });
    await waitFor(() => expect(result.current.feed.items).toHaveLength(1));
    /** @type {unknown} */
    let failure = null;
    act(() => {
      result.current.like.mutate(
        { postId: ID(101), liked: true },
        { onError: (e) => void (failure = e) },
      );
    });
    await waitFor(() => expect(result.current.feed.items[0].post.liked).toBe(true));
    expect(result.current.feed.items[0].post.likeCount).toBe(1);
    await waitFor(() => expect(failure).not.toBeNull());
    expect(/** @type {any} */ (failure).code).toBe('PROFILE_INCOMPLETE');
    await waitFor(() => expect(result.current.feed.items[0].post.liked).toBe(false));
    expect(result.current.feed.items[0].post.likeCount).toBe(0);
  });

  it('like success keeps the server count; follow marks the club everywhere', async () => {
    const api = fakeApi({
      'GET /v1/feed/v2': () => [200, { items: [item(1), item(2)], nextCursor: null }],
      'POST /v1/feed/posts/:id/like': () => [200, { liked: true, likeCount: 7 }],
      'POST /v1/clubs/:id/follow': () => [200, { following: true, followerCount: 3 }],
    });
    const { result } = renderHook(
      () => ({ feed: useFeedV2('for_you'), like: useLikePost(), follow: useFollowClub() }),
      { wrapper: wrapper(api).Wrapper },
    );
    await waitFor(() => expect(result.current.feed.items).toHaveLength(2));
    await act(() => result.current.like.mutateAsync({ postId: ID(101), liked: true }));
    await waitFor(() => expect(result.current.feed.items[0].post.likeCount).toBe(7));
    await act(() => result.current.follow.mutateAsync({ clubId: ID(1), following: true }));
    await waitFor(() =>
      expect(result.current.feed.items.every((/** @type {any} */ i) => i.post.following)).toBe(
        true,
      ),
    );
  });
});
